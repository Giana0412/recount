import { describe, it, expect } from 'vitest';
import { buildAll } from './generate';
import { scoreDeck, summarize } from './score';
import { checkAll } from '../src/engine/check';
import { findMentions } from '../src/engine/mentions';
import { validateClaims } from '../src/llm/prompt';

const decks = buildAll();

describe('eval set', () => {
  it('has 20 decks, English and Korean, with controls', () => {
    expect(decks).toHaveLength(20);
    expect(decks.filter(d => d.lang === 'ko')).toHaveLength(10);
    expect(decks.filter(d => d.gold.every(g => g.expect === 'ok')).length).toBe(4);
  });

  it('engine gives exactly the expected status for every gold claim', () => {
    for (const d of decks) {
      const m = findMentions(d.pages);
      const claims = validateClaims({ claims: d.gold.map(g => ({ ...g, note: g.why })) }, m);
      const f = checkAll(claims, m);
      expect(f.map(x => `${d.id} ${x.status}`)).toEqual(d.gold.map(g => `${d.id} ${g.expect}`));
    }
  });

  it('gold claims score perfectly; an empty answer catches nothing', () => {
    const gold = summarize(decks.map(d => scoreDeck(d, { claims: d.gold.map(g => ({ ...g, note: g.why })) })));
    expect(gold.errorRecall).toBe(1);
    expect(gold.falseAlarms).toBe(0);
    const empty = summarize(decks.map(d => scoreDeck(d, { claims: [] })));
    expect(empty.errorRecall).toBe(0);
  });

  it('a wrong link that breaks is counted as a false alarm', () => {
    const d = decks[0];
    const s = scoreDeck(d, { claims: [{ kind: 'same', result: 'p1-n1', operands: ['p1-n3'], note: 'x' }] });
    expect(s.falseAlarms).toBe(1);
  });
});

describe('scoring is strict about what counts', () => {
  it('a wrong kind over the right numbers is not a catch', () => {
    const d = decks.find(x => x.gold.some(g => g.kind === 'same' && g.expect === 'magnitude'))!;
    const g = d.gold.find(x => x.kind === 'same')!;
    const s = scoreDeck(d, { claims: [{ kind: 'sum', result: g.result, operands: g.operands, note: 'x' }] });
    expect(s.caught).toBe(0);
  });
  it('a two-mention "same" that exposes the slip counts', () => {
    const d = decks.find(x => x.gold.some(g => g.kind === 'same' && g.expect === 'magnitude'))!;
    const g = d.gold.find(x => x.kind === 'same')!;
    const odd = g.operands[g.operands.length - 1];
    const s = scoreDeck(d, { claims: [{ kind: 'same', result: g.result, operands: [odd], note: 'x' }] });
    expect(s.caught).toBe(1);
    expect(s.falseAlarms).toBe(0);
  });
});
