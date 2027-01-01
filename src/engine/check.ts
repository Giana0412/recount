// Deterministic checks. The LLM only says what a number claims to be;
// every recomputed value below comes from code, never from the model.
import { parseNumber, roundingTolerance, type Parsed } from './parse';

export interface Mention {
  id: string; page: number; raw: string; label?: string;
  context?: string;       // the line it sits in (used for words like "fell" / 감소)
  scaleHint?: number;     // from a page note such as "(단위: 백만원)"
  currencyHint?: string;
}

const DOWN = /\b(fell|falls?|down|declin\w*|decreas\w*|drop\w*|lower|shr[au]nk|contract\w*)\b|감소|하락|줄었|줄어|역성장|축소|↓/i;

/** Parse, then apply the page's unit note if the number had no unit of its own. */
function read(m: Mention): Parsed | null {
  const p = parseNumber(m.raw);
  if (!p) return null;
  if (m.scaleHint && p.scale === 1 && !p.percent) {
    return { ...p, value: p.value * m.scaleHint, scale: m.scaleHint, currency: p.currency ?? m.currencyHint };
  }
  return p;
}

/** Range of f over every corner of the operands' rounding intervals. */
function spread(vals: Parsed[], f: (xs: number[]) => number): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (let mask = 0; mask < 1 << vals.length; mask++) {
    const xs = vals.map((p, i) => p.value + ((mask >> i) & 1 ? 1 : -1) * roundingTolerance(p));
    const y = f(xs);
    if (isFinite(y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
  }
  return [lo, hi];
}

export type ClaimKind =
  | 'sum'        // result = a + b + ...
  | 'difference' // result = a - b
  | 'product'    // result = a * b
  | 'ratio'      // result = a / b   (as a plain number or %)
  | 'share'      // result% = part / whole
  | 'growth'     // result% = (now - before) / before
  | 'same';      // all mentions describe one quantity and must match

export interface Claim {
  id: string;
  kind: ClaimKind;
  result: string;      // mention id (for 'same': the first one)
  operands: string[];  // mention ids, in order
  note?: string;       // the sentence that makes the claim
}

export type Status = 'ok' | 'mismatch' | 'magnitude' | 'currency-mix' | 'unreadable';

export interface Finding {
  claimId: string;
  kind: ClaimKind;
  status: Status;
  pages: number[];
  stated: string;
  recomputed?: number;
  formula: string;
  message: string;
}

function times(k: number): string {
  return `${Math.pow(10, Math.abs(k)).toLocaleString('en-US')}×`;
}

function fmtPct(x: number): string {
  return x.toFixed(Math.abs(x) >= 10 ? 1 : 2).replace(/\.?0+$/, '') + '%';
}

function fmt(x: number): string {
  const a = Math.abs(x);
  if (a >= 1e12) return (x / 1e12).toFixed(2).replace(/\.?0+$/, '') + 'T';
  if (a >= 1e9) return (x / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (a >= 1e6) return (x / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (Number.isInteger(x)) return x.toLocaleString('en-US');
  return x.toFixed(4).replace(/\.?0+$/, '');
}

/** If two numbers differ by a clean power of ten, a digit or unit slipped. */
export function powerOfTenSlip(a: number, b: number): number | null {
  if (a === 0 || b === 0) return null;
  const r = Math.log10(Math.abs(a / b));
  const k = Math.round(r);
  if (k !== 0 && Math.abs(r - k) < 0.02) return k;
  return null;
}

export function checkClaim(claim: Claim, mentions: Map<string, Mention>): Finding {
  const get = (id: string) => mentions.get(id);
  const res = get(claim.result);
  const ops = claim.operands.map(get);
  const pages = [res, ...ops].filter(Boolean).map(m => m!.page);
  const base: Omit<Finding, 'status' | 'message' | 'formula'> = {
    claimId: claim.id, kind: claim.kind, pages: [...new Set(pages)], stated: res?.raw ?? '?',
  };
  if (!res || ops.some(o => !o)) {
    return { ...base, status: 'unreadable', formula: '', message: 'A referenced number is missing.' };
  }
  const R0 = read(res);
  const O = ops.map(o => read(o!));
  if (!R0 || O.some(o => !o)) {
    return { ...base, status: 'unreadable', formula: '', message: 'Could not read one of the numbers.' };
  }
  let R: Parsed = R0;
  const P = O as Parsed[];
  const names = ops.map(o => o!.label ?? o!.raw);

  // currency consistency for additive claims
  const curs = new Set([R, ...P].filter(p => !p.percent && p.currency).map(p => p.currency));
  if ((claim.kind === 'sum' || claim.kind === 'difference' || claim.kind === 'same') && curs.size > 1) {
    return { ...base, status: 'currency-mix', formula: '', message: `Mixes currencies: ${[...curs].join(', ')}.` };
  }

  let expected: number;
  let formula: string;
  let tol = roundingTolerance(R);
  let range: [number, number] | null = null; // for non-additive kinds: all values the rounded inputs allow
  switch (claim.kind) {
    case 'sum':
      expected = P.reduce((s, p) => s + p.value, 0);
      formula = names.join(' + ');
      tol += P.reduce((s, p) => s + roundingTolerance(p), 0);
      break;
    case 'difference':
      expected = P[0].value - P.slice(1).reduce((s, p) => s + p.value, 0);
      formula = names.join(' − ');
      tol += P.reduce((s, p) => s + roundingTolerance(p), 0);
      break;
    case 'product': {
      const f = (xs: number[]) => xs.reduce((acc, x, i) => acc * (P[i].percent ? x / 100 : x), 1);
      expected = f(P.map(p => p.value));
      formula = names.join(' × ');
      range = spread(P, f);
      break;
    }
    case 'ratio':
    case 'share': {
      const f = (xs: number[]) => (xs[0] / xs[1]) * (R.percent ? 100 : 1);
      expected = f(P.map(p => p.value));
      formula = `${names[0]} ÷ ${names[1]}${R.percent ? ' × 100' : ''}`;
      range = spread(P.slice(0, 2), f);
      break;
    }
    case 'growth': {
      // "fell 20%" / "20% 감소": the stated figure is a decline even without a minus sign
      if (R.value > 0 && DOWN.test(res.context ?? claim.note ?? '')) R = { ...R, value: -R.value };
      const f = (xs: number[]) => ((xs[0] - xs[1]) / Math.abs(xs[1])) * (R.percent ? 100 : 1);
      expected = f(P.map(p => p.value));
      formula = `(${names[0]} − ${names[1]}) ÷ ${names[1]}${R.percent ? ' × 100' : ''}`;
      range = spread(P.slice(0, 2), f);
      break;
    }
    case 'same': {
      const bad = P.find(p => Math.abs(p.value - R.value) > roundingTolerance(R) + roundingTolerance(p));
      formula = [res.raw, ...ops.map(o => o!.raw)].join(' = ');
      if (!bad) return { ...base, status: 'ok', formula, recomputed: R.value, message: 'Consistent across the deck.' };
      const k = powerOfTenSlip(R.value, bad.value);
      return {
        ...base, status: k ? 'magnitude' : 'mismatch', formula, recomputed: bad.value,
        message: k
          ? `The same figure appears as ${res.raw} and ${bad.raw}: off by ${times(k)}. Likely a slipped digit or unit.`
          : `The same figure appears as ${res.raw} and ${bad.raw}.`,
      };
    }
  }

  const within = range
    ? R.value >= range[0] - tol - 1e-9 * Math.abs(range[0]) && R.value <= range[1] + tol + 1e-9 * Math.abs(range[1])
    : Math.abs(R.value - expected) <= tol;
  if (within) {
    return { ...base, status: 'ok', recomputed: expected, formula, message: 'Matches.' };
  }
  const k = powerOfTenSlip(R.value, expected);
  const shown = R.percent ? fmtPct(expected) : fmt(expected);
  return {
    ...base,
    status: k ? 'magnitude' : 'mismatch',
    recomputed: expected,
    formula,
    message: k
      ? `Stated ${res.raw}, but ${formula} = ${shown}: off by ${times(k)}.`
      : `Stated ${res.raw}, but ${formula} = ${shown}.`,
  };
}

export function checkAll(claims: Claim[], mentions: Mention[]): Finding[] {
  const map = new Map(mentions.map(m => [m.id, m]));
  return claims.map(c => checkClaim(c, map));
}
