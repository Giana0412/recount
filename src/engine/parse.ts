// Parse a number as written on a slide into a plain value.
// Handles: "1,234.5", "12%", "HKD 6B", "$4.5bn", "9.6 billion", "600M", "60억", "3조 2천억", "1.2만", "₩500백만".

export interface Parsed {
  value: number;        // in base units (e.g. 6B -> 6_000_000_000); for percents, 12% -> 12
  percent: boolean;
  currency?: string;
  decimals: number;     // digits after the decimal point as written (for rounding tolerance)
  scale: number;        // multiplier implied by the unit word (1, 1e3, 1e6, 1e8 ...)
  raw: string;
}

const EN_SCALE: Record<string, number> = {
  k: 1e3, thousand: 1e3,
  m: 1e6, mn: 1e6, mm: 1e6, million: 1e6,
  b: 1e9, bn: 1e9, billion: 1e9,
  t: 1e12, tn: 1e12, trillion: 1e12,
};
const KO_BIG: Record<string, number> = { 만: 1e4, 억: 1e8, 조: 1e12 };
const KO_SMALL: Record<string, number> = { 십: 10, 백: 100, 천: 1000 };

const CURRENCY = /(HKD|HK\$|USD|US\$|KRW|EUR|GBP|CNY|RMB|JPY|\$|₩|€|£|¥|원|달러|홍콩달러|위안|엔)/i;

function curName(s: string): string | undefined {
  const m = s.match(CURRENCY);
  if (!m) return undefined;
  const c = m[1].toUpperCase();
  const map: Record<string, string> = {
    'HK$': 'HKD', '홍콩달러': 'HKD', '$': 'USD', 'US$': 'USD', '달러': 'USD',
    '₩': 'KRW', '원': 'KRW', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '엔': 'JPY',
    'RMB': 'CNY', '위안': 'CNY',
  };
  return map[c] ?? map[m[1]] ?? c;
}

function decimalsOf(numStr: string): number {
  const i = numStr.indexOf('.');
  return i < 0 ? 0 : numStr.length - i - 1;
}

/** Korean compound like "3조 2천억", "1억 5천만", "60억", "1.2만", "2천원", "1억 5,000원" */
function parseKorean(s: string): { value: number; decimals: number; scale: number } | null {
  if (!/\d\s*[십백천만억조]/.test(s)) return null;
  const re = /(\d[\d,]*(?:\.\d+)?)\s*([십백천]?)\s*([만억조]?)/g;
  let total = 0, found = false, decimals = 0, smallestScale = Infinity;
  for (const m of s.matchAll(re)) {
    const numStr = m[1].replace(/,/g, '');
    const n = parseFloat(numStr);
    const small = m[2] ? KO_SMALL[m[2]] : 1;
    const big = m[3] ? KO_BIG[m[3]] : 1;
    if (!m[2] && !m[3] && !found) continue; // a bare number only counts after a unit: "1억 5,000"
    total += n * small * big;
    // "5천억" is written to the 천 place, but people round prose figures: use one tenth of it
    const sc = m[2] ? (small * big) / 10 : big;
    smallestScale = Math.min(smallestScale, sc);
    decimals = Math.max(decimals, decimalsOf(numStr));
    found = true;
  }
  if (!found) return null;
  return { value: total, decimals, scale: smallestScale };
}

/** A leading minus (before or after the currency) or accounting parentheses. */
function isNegative(s: string): boolean {
  const beforeDigit = s.slice(0, s.search(/\d/));
  if (/[-−–]/.test(beforeDigit)) return true;
  return /\(/.test(beforeDigit) && /\d[^(]*\)/.test(s);
}

export function parseNumber(rawIn: string): Parsed | null {
  const raw = rawIn.trim();
  const s = raw.replace(/\u00a0/g, ' ');
  if (!/\d/.test(s)) return null;
  const neg = isNegative(s);
  const percent = /%|퍼센트|percent/i.test(s);
  const currency = curName(s);

  const ko = parseKorean(s);
  if (ko) {
    return { value: neg ? -ko.value : ko.value, percent, currency, decimals: ko.decimals, scale: ko.scale, raw };
  }

  const m = s.match(/(\d[\d,]*(?:\.\d+)?|\.\d+)\)?\s*(k|thousand|mn|mm|m|million|bn|b|billion|tn|t|trillion)?\b/i);
  if (!m) return null;
  const numStr = m[1].replace(/,/g, '');
  const n = parseFloat(numStr);
  if (!isFinite(n)) return null;
  const scale = m[2] ? EN_SCALE[m[2].toLowerCase()] ?? 1 : 1;
  return {
    value: (neg ? -1 : 1) * n * scale,
    percent, currency, decimals: decimalsOf(numStr), scale, raw,
  };
}

/** Half of the last displayed digit, in base units: 9.6B -> 0.05B. */
export function roundingTolerance(p: Parsed): number {
  return 0.5 * Math.pow(10, -p.decimals) * p.scale;
}
