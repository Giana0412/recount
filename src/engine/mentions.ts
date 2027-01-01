// Find every number on every page, deterministically. The LLM later refers to
// these by id ("p3-n2"), so it never has to type a number itself.
import { parseNumber } from './parse';
import type { Mention } from './check';

export interface PageText { page: number; lines: string[] }

export interface FoundMention extends Mention { context: string }

const CUR = String.raw`(?:HKD|HK\$|USD|US\$|KRW|EUR|GBP|CNY|RMB|JPY|\$|₩|€|£|¥)`;
const DIG = String.raw`\d+(?:,\d{3})*(?:\.\d+)?`;
const NUM = String.raw`\(?[-−–]?${DIG}\)?`;
const EN = String.raw`(?:\s?(?:thousand|million|billion|trillion|mn|bn|tn|k|m|b|t)\b)`;
// 2천 · 60억 · 3조 2천억 · 1억 5,000
const KO = String.raw`(?:\s?[십백천]?[만억조]?(?<=[십백천만억조])(?:\s?${DIG}\s?(?:[십백천]?[만억조]|[십백천])|\s?${DIG}(?=\s?원))*)`;
const TAIL = String.raw`(?:\s?(?:%|퍼센트|원|달러|홍콩달러|위안|엔))?\)?`;
const SIGNED_CUR = String.raw`(?:\(?[-−–]?${CUR}\s?)`;
const RE = new RegExp(String.raw`${SIGNED_CUR}?${NUM}(?:${EN}|${KO})?${TAIL}`, 'giu');

/** "(단위: 백만원)", "(in HKD millions)", "US$ m" style notes that set the unit for bare numbers. */
const UNIT_NOTES: [RegExp, number, string?][] = [
  [/단위\s*[:：]?\s*백만\s*원/, 1e6, 'KRW'], [/단위\s*[:：]?\s*억\s*원/, 1e8, 'KRW'],
  [/단위\s*[:：]?\s*천\s*원/, 1e3, 'KRW'], [/단위\s*[:：]?\s*만\s*원/, 1e4, 'KRW'],
  [/\(?\s*in\s+(?:HKD|HK\$)\s*(?:millions|mn|m)\s*\)?/i, 1e6, 'HKD'],
  [/\(?\s*in\s+(?:USD|US\$|\$)\s*(?:millions|mn|m)\s*\)?/i, 1e6, 'USD'],
  [/\(?\s*in\s+millions\s*\)?/i, 1e6], [/\(?\s*in\s+thousands\s*\)?/i, 1e3], [/\(?\s*in\s+billions\s*\)?/i, 1e9],
];

function pageUnit(lines: string[]): { scale: number; currency?: string } | undefined {
  for (const line of lines) {
    for (const [re, scale, currency] of UNIT_NOTES) if (re.test(line)) return { scale, currency };
  }
  return undefined;
}

function isNoise(tok: string, line: string, at: number): boolean {
  const t = tok.trim();
  if (/^\d{4}$/.test(t) && +t >= 1900 && +t <= 2100) return true; // a year
  if (/^\d{1,3}$/.test(t)) {
    if (line.trim() === t) return true;                              // a page number alone on its line
    if (line.slice(0, at).trim() === '' && /^[.)]/.test(line.slice(at + tok.length))) return true; // "1." list index
    if (/[A-Za-z]$/.test(line.slice(0, at))) return true;            // part of a name like FY2026 / Q3
  }
  return false;
}

export function findMentions(pages: PageText[]): FoundMention[] {
  const out: FoundMention[] = [];
  for (const p of pages) {
    let n = 0;
    const unit = pageUnit(p.lines);
    for (const line of p.lines) {
      for (const m of line.matchAll(RE)) {
        let raw = m[0].trim();
        const at = m.index ?? 0;
        // "10-12%": the dash is a range, not a minus
        if (/^[-−–]/.test(raw) && /\d$/.test(line.slice(0, at))) raw = raw.slice(1);
        if (isNoise(m[0], line, at)) continue;
        const parsed = parseNumber(raw);
        if (!parsed) continue;
        n += 1;
        const found: FoundMention = { id: `p${p.page}-n${n}`, page: p.page, raw, context: line.trim().slice(0, 160) };
        if (unit && parsed.scale === 1 && !parsed.percent && !parsed.currency && !/원|달러|위안|엔/.test(raw)) {
          found.scaleHint = unit.scale;
          if (unit.currency) found.currencyHint = unit.currency;
        }
        out.push(found);
      }
    }
  }
  return out;
}
