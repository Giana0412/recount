import { describe, it, expect } from 'vitest';
import { parseNumber, roundingTolerance } from './parse';
import { checkAll, powerOfTenSlip, type Mention, type Claim } from './check';

describe('parseNumber', () => {
  it.each([
    ['HKD 6B', 6e9, 'HKD'],
    ['$4.5bn', 4.5e9, 'USD'],
    ['9.6 billion', 9.6e9, undefined],
    ['600M', 6e8, undefined],
    ['1,234.5', 1234.5, undefined],
    ['60억 홍콩달러', 6e9, 'HKD'],
    ['3조 2천억', 3.2e12, undefined],
    ['1억 5천만원', 1.5e8, 'KRW'],
    ['1.2만', 12000, undefined],
    ['(250)', -250, undefined],
  ])('%s', (raw, value, cur) => {
    const p = parseNumber(raw)!;
    expect(p.value).toBeCloseTo(value as number, 0);
    expect(p.currency).toBe(cur);
  });
  it('percent', () => {
    const p = parseNumber('12.5%')!;
    expect(p.percent).toBe(true);
    expect(p.value).toBe(12.5);
  });
  it('tolerance follows displayed precision', () => {
    expect(roundingTolerance(parseNumber('9.6B')!)).toBeCloseTo(0.05e9);
    expect(roundingTolerance(parseNumber('60억')!)).toBeCloseTo(0.5e8);
  });
});

describe('checks', () => {
  const m = (id: string, raw: string, page = 1, label?: string): Mention => ({ id, raw, page, label });

  it('HSBC case: premium base slipped by 10x', () => {
    const mentions = [m('prem', 'HKD 6B', 3, 'Premium income'), m('base', 'HKD 600M', 5, 'Investment base')];
    const claims: Claim[] = [{ id: 'c1', kind: 'same', result: 'prem', operands: ['base'] }];
    const [f] = checkAll(claims, mentions);
    expect(f.status).toBe('magnitude');
    expect(f.pages).toEqual([3, 5]);
  });

  it('sum within rounding is ok, outside is a mismatch', () => {
    const mentions = [m('a', '1.2B'), m('b', '3.4B'), m('t', '4.6B'), m('t2', '4.9B')];
    const r = checkAll([
      { id: 'ok', kind: 'sum', result: 't', operands: ['a', 'b'] },
      { id: 'bad', kind: 'sum', result: 't2', operands: ['a', 'b'] },
    ], mentions);
    expect(r.map(x => x.status)).toEqual(['ok', 'mismatch']);
  });

  it('share and growth', () => {
    const mentions = [m('part', '45'), m('whole', '180'), m('s', '25%'), m('now', '120'), m('before', '100'), m('g', '15%')];
    const r = checkAll([
      { id: 's', kind: 'share', result: 's', operands: ['part', 'whole'] },
      { id: 'g', kind: 'growth', result: 'g', operands: ['now', 'before'] },
    ], mentions);
    expect(r[0].status).toBe('ok');
    expect(r[1].status).toBe('mismatch');
    expect(r[1].recomputed).toBeCloseTo(20);
  });

  it('currency mix is flagged before arithmetic', () => {
    const r = checkAll([{ id: 'x', kind: 'sum', result: 't', operands: ['a', 'b'] }],
      [m('a', 'HKD 1B'), m('b', 'USD 1B'), m('t', 'HKD 2B')]);
    expect(r[0].status).toBe('currency-mix');
  });

  it('power of ten slip', () => {
    expect(powerOfTenSlip(6e9, 6e8)).toBe(1);
    expect(powerOfTenSlip(6e9, 5.9e9)).toBeNull();
  });
});
