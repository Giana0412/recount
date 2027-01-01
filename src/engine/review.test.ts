// Cases from the 2027-01-01 code review: each one was wrong before the fix.
import { describe, it, expect } from 'vitest';
import { parseNumber, roundingTolerance } from './parse';
import { findMentions } from './mentions';
import { checkAll, type Claim } from './check';

const raws = (line: string) => findMentions([{ page: 1, lines: [line] }]).map(m => m.raw);
const run = (lines: string[], claims: Omit<Claim, 'id'>[]) => {
  const m = findMentions([{ page: 1, lines }]);
  return checkAll(claims.map((c, i) => ({ ...c, id: `c${i}` })), m);
};

describe('parsing', () => {
  it('reads 천/백/십 without 만억조', () => {
    expect(raws('가격 2천원')).toEqual(['2천원']);
    expect(parseNumber('2천원')!.value).toBe(2000);
  });
  it('keeps a bare tail inside a Korean compound', () => {
    expect(parseNumber('1억 5,000원')!.value).toBe(100_005_000);
  });
  it('does not give 5천억 a ±500억 tolerance', () => {
    expect(roundingTolerance(parseNumber('5천억')!)).toBeLessThanOrEqual(50e8);
  });
  it('keeps the sign with a currency', () => {
    expect(raws('Net -HKD 5M')).toEqual(['-HKD 5M']);
    expect(parseNumber('-HKD 5M')!.value).toBe(-5e6);
    expect(raws('Loss (HKD 5M)')).toEqual(['(HKD 5M)']);
    expect(parseNumber('(HKD 5M)')!.value).toBe(-5e6);
    expect(parseNumber('$(250)M')!.value).toBe(-250e6);
  });
  it('does not read a range as a negative', () => {
    expect(raws('margin 10-12%').map(r => parseNumber(r)!.value)).toEqual([10, 12]);
  });
});

describe('checks', () => {
  it('ratio/growth allow operand rounding', () => {
    const f = run(['Revenue 1.4B, up 21% from 1.2B'], [{ kind: 'growth', result: 'p1-n2', operands: ['p1-n1', 'p1-n3'] }]);
    expect(f[0].status).toBe('ok'); // 1.35..1.45 over 1.15..1.25 spans 8%..26%
  });
  it('growth still catches a real miss', () => {
    const f = run(['Revenue 1.40B, up 30% from 1.20B'], [{ kind: 'growth', result: 'p1-n2', operands: ['p1-n1', 'p1-n3'] }]);
    expect(f[0].status).toBe('mismatch');
  });
  it('reads "fell 20%" as −20%', () => {
    const f = run(['Revenue 80M, fell 20% from 100M'], [{ kind: 'growth', result: 'p1-n2', operands: ['p1-n1', 'p1-n3'] }]);
    expect(f[0].status).toBe('ok');
    const k = run(['매출 80억원으로 전년 100억원 대비 20% 감소'], [{ kind: 'growth', result: 'p1-n3', operands: ['p1-n1', 'p1-n2'] }]);
    expect(k[0].status).toBe('ok');
  });
  it('flags "up 20%" when it actually fell', () => {
    const f = run(['Revenue 80M, up 20% from 100M'], [{ kind: 'growth', result: 'p1-n2', operands: ['p1-n1', 'p1-n3'] }]);
    expect(f[0].status).toBe('mismatch');
  });
  it('applies a page unit note to bare numbers', () => {
    const m = findMentions([{ page: 1, lines: ['(단위: 백만원)', '매출 480', '요약: 매출 4.8억원'] }]);
    const f = checkAll([{ id: 'c', kind: 'same', result: m[0].id, operands: [m[1].id] }], m);
    expect(f[0].status).toBe('ok');
  });
});
