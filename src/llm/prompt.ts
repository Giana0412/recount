// What the model is asked to do: link numbers that are supposed to agree.
// It returns ids only. Code does all arithmetic (engine/check.ts).
import type { Claim, ClaimKind } from '../engine/check';
import type { FoundMention } from '../engine/mentions';

export const KINDS: ClaimKind[] = ['sum', 'difference', 'product', 'ratio', 'share', 'growth', 'same'];

export const CLAIM_SCHEMA = {
  type: 'object',
  properties: {
    claims: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['sum', 'difference', 'product', 'ratio', 'share', 'growth', 'same'] },
          result: { type: 'string', description: 'mention id of the stated result' },
          operands: { type: 'array', items: { type: 'string' }, description: 'mention ids, in formula order' },
          note: { type: 'string', description: 'the sentence or table row that makes the claim, quoted' },
        },
        required: ['kind', 'result', 'operands', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['claims'],
  additionalProperties: false,
} as const;

/** Hard limits so one request can't run up a bill. */
export const LIMITS = { maxMentions: 600, maxContextChars: 160 } as const;

export function buildPrompt(mentions: FoundMention[]): string {
  const list = mentions.map(m => `${m.id} | p.${m.page} | ${m.raw} | ${m.context}`).join('\n');
  return [
    'You check slide decks for arithmetic consistency.',
    'Below is every number found in the deck, one per line: id | page | number as written | the line it sits in.',
    'Find places where the deck implies a relationship between numbers:',
    '- sum: a total equals its parts. difference: a gap or change in absolute terms.',
    '- product: price x quantity, rate x base. ratio: a multiple or margin. share: a part as % of a whole.',
    '- growth: a % change between two periods (operands: [now, before]).',
    '- same: one quantity repeated on different pages or lines (operands: the other mentions).',
    'Rules: use only ids from the list. Never write a number yourself. Do not judge whether the math is right;',
    'only link numbers the text says belong together. Skip anything you are unsure about.',
    '',
    list,
  ].join('\n');
}

/** Drop anything the model invented or malformed. */
export function validateClaims(raw: unknown, mentions: FoundMention[]): Claim[] {
  const ids = new Set(mentions.map(m => m.id));
  const arr = (raw as { claims?: unknown })?.claims;
  if (!Array.isArray(arr)) return [];
  const out: Claim[] = [];
  arr.forEach((c, i) => {
    const k = c?.kind as ClaimKind;
    if (!KINDS.includes(k) || typeof c.result !== 'string' || !Array.isArray(c.operands)) return;
    const ops = c.operands.filter((o: unknown) => typeof o === 'string');
    if (!ids.has(c.result) || ops.length === 0 || ops.some((o: string) => !ids.has(o))) return;
    const need = k === 'growth' || k === 'ratio' || k === 'share' ? 2 : 1;
    if (ops.length < need) return;
    out.push({ id: `c${i + 1}`, kind: k, result: c.result, operands: ops, note: typeof c.note === 'string' ? c.note : undefined });
  });
  return out;
}
