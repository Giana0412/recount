// Scores a set of model outputs against the eval decks.
//   npx tsx evals/score.ts gold            -> feeds the gold claims (checks the engine alone)
//   npx tsx evals/score.ts <dir> [label]   -> <dir>/NN.json holds the model's {"claims": [...]} per deck
// Writes evals/results/<label>.md and prints the summary.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkAll, type Claim, type Finding } from '../src/engine/check';
import { findMentions } from '../src/engine/mentions';
import { validateClaims } from '../src/llm/prompt';
import { buildAll, type EvalDeck, type GoldClaim } from './generate';

export interface DeckScore {
  id: string; goldClaims: number; linked: number; planted: number; caught: number;
  falseAlarms: number; invalid: number; notes: string[];
}

const key = (ids: string[]) => [...ids].sort().join(',');

/**
 * A predicted claim answers a gold claim when it is the same kind over the same
 * numbers. For 'same', any two or more of the gold mentions will do: linking the
 * odd one out to just one of its twins is enough to expose it.
 */
function matches(c: Claim, g: GoldClaim): boolean {
  if (c.kind !== g.kind) return false;
  const ids = [c.result, ...c.operands];
  if (g.kind === 'same') {
    const gold = new Set([g.result, ...g.operands]);
    return ids.length >= 2 && ids.every(id => gold.has(id));
  }
  return key(ids) === key([g.result, ...g.operands]);
}

export function scoreDeck(deck: EvalDeck, raw: unknown): DeckScore {
  const mentions = findMentions(deck.pages);
  const claims = validateClaims(raw, mentions);
  const rawCount = Array.isArray((raw as { claims?: unknown[] })?.claims) ? (raw as { claims: unknown[] }).claims.length : 0;
  const findings: Finding[] = checkAll(claims, mentions);
  const planted = deck.gold.filter(g => g.expect !== 'ok');
  const notes: string[] = [];

  const linked = deck.gold.filter(g => claims.some(c => matches(c, g))).length;
  let caught = 0;
  for (const g of planted) {
    const hit = claims.some(c => matches(c, g) && findings.find(f => f.claimId === c.id)?.status !== 'ok');
    if (hit) caught += 1; else notes.push(`missed ${g.why} (${g.expect})`);
  }
  let falseAlarms = 0;
  for (const c of claims) {
    const f = findings.find(x => x.claimId === c.id)!;
    if (f.status === 'ok') continue;
    if (!planted.some(g => matches(c, g))) { falseAlarms += 1; notes.push(`false alarm: ${f.message}`); }
  }
  return { id: deck.id, goldClaims: deck.gold.length, linked, planted: planted.length, caught, falseAlarms, invalid: rawCount - claims.length, notes };
}

export function summarize(scores: DeckScore[]) {
  const sum = (k: keyof DeckScore) => scores.reduce((s, x) => s + (x[k] as number), 0);
  return {
    decks: scores.length,
    linkRecall: sum('linked') / sum('goldClaims'),
    errorRecall: sum('caught') / sum('planted'),
    falseAlarms: sum('falseAlarms'),
    invalid: sum('invalid'),
    caught: sum('caught'), planted: sum('planted'),
  };
}

function goldAsClaims(deck: EvalDeck) {
  return { claims: deck.gold.map(g => ({ kind: g.kind, result: g.result, operands: g.operands, note: g.why })) };
}

if (process.argv[1]?.endsWith('score.ts')) {
  const src = process.argv[2] ?? 'gold';
  const label = (process.argv[3]?.startsWith('--') ? undefined : process.argv[3]) ?? (src === 'gold' ? 'gold' : src.split('/').filter(Boolean).pop()!);
  const decks = buildAll();
  const scores = decks.map(d => {
    if (src === 'gold') return scoreDeck(d, goldAsClaims(d));
    const p = `${src}/${d.id}.json`;
    if (!existsSync(p)) {
      if (!process.argv.includes('--allow-missing')) throw new Error(`missing model output ${p} (pass --allow-missing to score it as empty)`);
      return scoreDeck(d, { claims: [] });
    }
    return scoreDeck(d, JSON.parse(readFileSync(p, 'utf8')));
  });
  const s = summarize(scores);
  const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
  const lines = [
    `# Eval: ${label}`, '',
    `- Decks: ${s.decks}`,
    `- Planted errors caught: ${s.caught}/${s.planted} (${pct(s.errorRecall)})`,
    `- False alarms: ${s.falseAlarms}`,
    `- Gold claims linked: ${pct(s.linkRecall)}`,
    `- Invalid claims dropped: ${s.invalid}`, '',
    '| deck | linked | caught | false alarms | notes |', '|---|---|---|---|---|',
    ...scores.map(x => `| ${x.id} | ${x.linked}/${x.goldClaims} | ${x.caught}/${x.planted} | ${x.falseAlarms} | ${x.notes.join('; ')} |`),
  ];
  mkdirSync('evals/results', { recursive: true });
  writeFileSync(`evals/results/${label}.md`, lines.join('\n') + '\n');
  console.log(lines.slice(0, 7).join('\n'));
}
