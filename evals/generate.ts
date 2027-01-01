// Builds the eval set: 20 small decks (English and Korean) with known answers.
// Each deck lists the claims a careful reader would check (gold) and which of
// them were deliberately broken. Seeded, so the set is the same on every run.
//   npx tsx evals/generate.ts   (writes evals/decks/NN.json and NN.html)
import { mkdirSync, writeFileSync } from 'node:fs';
import { findMentions, type PageText } from '../src/engine/mentions';
import type { ClaimKind, Status } from '../src/engine/check';

export interface GoldClaim { kind: ClaimKind; result: string; operands: string[]; expect: Status; why: string }
export interface EvalDeck { id: string; title: string; lang: 'en' | 'ko'; pages: PageText[]; gold: GoldClaim[] }

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Err = 'magnitude' | 'sum' | 'growth' | 'share' | 'currency' | 'none';

/** Writes lines while tracking the id each emitted number will get. */
class Deck {
  pages: PageText[] = [];
  private n = 0;
  private expected: string[] = [];
  page() { this.pages.push({ page: this.pages.length + 1, lines: [] }); this.n = 0; }
  /** A line with numbers marked as {}; returns their ids in order. */
  line(tpl: string, ...raws: string[]): string[] {
    let i = 0;
    const ids: string[] = [];
    const text = tpl.replace(/\{\}/g, () => {
      const r = raws[i++];
      this.n += 1;
      const id = `p${this.pages.length}-n${this.n}`;
      ids.push(id);
      this.expected.push(`${id} ${r}`);
      return r;
    });
    this.pages[this.pages.length - 1].lines.push(text);
    return ids;
  }
  text(t: string) { this.pages[this.pages.length - 1].lines.push(t); }
  verify(id: string) {
    const got = findMentions(this.pages).map(m => `${m.id} ${m.raw}`);
    if (JSON.stringify(got) !== JSON.stringify(this.expected)) {
      throw new Error(`${id}: mentions differ\n got ${JSON.stringify(got)}\nwant ${JSON.stringify(this.expected)}`);
    }
  }
}

const EN_NAMES = ['Harbour Tea Co.', 'Kowloon Bikes', 'Peak Dental Group', 'Tidewater Logistics', 'Lantern Books',
  'Northpoint Clinics', 'Jade Fitness', 'Causeway Foods', 'Silvermine Software', 'Aberdeen Marine'];
const KO_NAMES = ['한빛식품', '바람정밀', '누리헬스케어', '다온물류', '가람에너지', '솔빛제약', '하람리테일', '새롬모빌리티', '온담금융', '별하소재'];
const SEGS_EN = [['Retail', 'Online', 'Wholesale'], ['Hong Kong', 'Mainland', 'Overseas'], ['Products', 'Services', 'Licensing']];
const SEGS_KO = [['국내', '수출', '기타'], ['제품', '상품', '용역'], ['소비자', '기업', '해외']];

const r1 = (x: number) => Math.round(x * 10) / 10;

function enDeck(k: number, err: Err[], rand: () => number): EvalDeck {
  const id = String(k + 1).padStart(2, '0');
  const name = EN_NAMES[k % EN_NAMES.length];
  const cur = ['HKD ', 'US$', '$'][k % 3];
  const unit = k % 2 ? 'M' : 'bn';
  const segNames = SEGS_EN[k % 3];
  // exact values; the deck prints them rounded, so checks must allow for rounding
  const segs = [20 + rand() * 30, 5 + rand() * 20, 2 + rand() * 10];
  const total = segs.reduce((a, b) => a + b, 0);
  const prev = total / (1.05 + rand() * 0.3);
  const growth = r1((total - prev) / prev * 100);
  const share = r1(segs[1] / total * 100);
  const stores = 8 + Math.floor(rand() * 40);
  const per = Math.round(total / stores * 100) / 100;
  const f = (x: number, c = cur) => `${c}${x.toFixed(1)}${unit}`;
  const gold: GoldClaim[] = [];
  const d = new Deck();

  d.page(); d.text(`${name} — FY2026 review`);
  const stated = err.includes('growth') ? r1(growth + 4 + rand() * 6) : growth;
  const [a, g, b] = d.line('Revenue {}, up {} from {} last year', f(total), `${stated}%`, f(prev));
  gold.push({ kind: 'growth', result: g, operands: [a, b], expect: err.includes('growth') ? 'mismatch' : 'ok', why: 'headline growth' });
  const [s, p] = d.line('{} locations, averaging {} each', String(stores), `${cur}${per.toFixed(2)}${unit}`);
  gold.push({ kind: 'ratio', result: p, operands: [a, s], expect: 'ok', why: 'revenue per location' });

  d.page(); d.text('Revenue by segment');
  const shown = [...segs];
  if (err.includes('sum')) shown[0] = shown[0] + 1.5 + rand() * 3;
  const segIds = shown.map((v, i) => d.line(`${segNames[i]} {}`, err.includes('currency') && i === 2 ? f(v, 'RMB ') : f(v))[0]);
  const [t] = d.line('Total {}', f(total));
  gold.push({ kind: 'sum', result: t, operands: segIds, expect: err.includes('currency') ? 'currency-mix' : err.includes('sum') ? 'mismatch' : 'ok', why: 'segment total' });
  const sh = err.includes('share') ? r1(share * 1.3 + 2) : share;
  const [shId] = d.line(`${segNames[1]} is {} of revenue`, `${sh}%`);
  gold.push({ kind: 'share', result: shId, operands: [segIds[1], t], expect: err.includes('share') ? 'mismatch' : 'ok', why: 'segment share' });

  d.page(); d.text('Outlook');
  const rep = err.includes('magnitude') ? f(total * 10) : f(total);
  const [o] = d.line('Building on FY2026 revenue of {}, we plan further openings', rep);
  gold.push({ kind: 'same', result: a, operands: [t, o], expect: err.includes('magnitude') ? 'magnitude' : 'ok', why: 'revenue repeated' });
  d.verify(id);
  return { id, title: name, lang: 'en', pages: d.pages, gold };
}

function koDeck(k: number, err: Err[], rand: () => number): EvalDeck {
  const id = String(k + 1).padStart(2, '0');
  const name = KO_NAMES[k % KO_NAMES.length];
  const segNames = SEGS_KO[k % 3];
  const segs = [800 + Math.floor(rand() * 2000), 300 + Math.floor(rand() * 900), 50 + Math.floor(rand() * 300)];
  const total = segs.reduce((a, b) => a + b, 0);
  const prev = Math.round(total / (1.04 + rand() * 0.3));
  const growth = r1((total - prev) / prev * 100);
  const op = Math.round(total * (0.05 + rand() * 0.12));
  const margin = r1(op / total * 100);
  const f = (x: number) => x >= 10000
    ? `${Math.floor(x / 10000)}조 ${(x % 10000).toLocaleString('en-US')}억원`
    : `${x.toLocaleString('en-US')}억원`;
  const gold: GoldClaim[] = [];
  const d = new Deck();

  d.page(); d.text(`${name} 2026년 실적 보고`);
  const stated = err.includes('growth') ? r1(growth + 5 + rand() * 5) : growth;
  const [a, b, g] = d.line('매출액 {}, 전년 {} 대비 {} 성장', f(total), f(prev), `${stated}%`);
  gold.push({ kind: 'growth', result: g, operands: [a, b], expect: err.includes('growth') ? 'mismatch' : 'ok', why: '매출 성장률' });
  const mStated = err.includes('share') ? r1(margin + 3) : margin;
  const [o, m] = d.line('영업이익 {}, 영업이익률 {}', f(op), `${mStated}%`);
  gold.push({ kind: 'share', result: m, operands: [o, a], expect: err.includes('share') ? 'mismatch' : 'ok', why: '영업이익률' });

  d.page(); d.text('부문별 매출');
  const shown = [...segs];
  if (err.includes('sum')) shown[1] += 100 + Math.floor(rand() * 200);
  const segIds = shown.map((v, i) => d.line(`${segNames[i]} {}`, err.includes('currency') && i === 2 ? `US$${(v / 14).toFixed(1)}M` : f(v))[0]);
  const [t] = d.line('합계 {}', f(total));
  gold.push({ kind: 'sum', result: t, operands: segIds, expect: err.includes('currency') ? 'currency-mix' : err.includes('sum') ? 'mismatch' : 'ok', why: '부문 합계' });

  d.page(); d.text('2027년 계획');
  const rep = err.includes('magnitude') ? f(Math.round(total / 10)) : f(total);
  const [r] = d.line('올해 매출 {}을 바탕으로 신규 투자를 늘린다', rep);
  gold.push({ kind: 'same', result: a, operands: [t, r], expect: err.includes('magnitude') ? 'magnitude' : 'ok', why: '매출 반복' });
  d.verify(id);
  return { id, title: name, lang: 'ko', pages: d.pages, gold };
}

// 20 decks: 4 clean controls, the rest with one or two planted errors.
const PLAN: Err[][] = [
  ['none'], ['magnitude'], ['sum'], ['growth'], ['share'], ['currency'], ['magnitude', 'growth'], ['none'], ['sum', 'share'], ['magnitude'],
  ['none'], ['growth'], ['sum'], ['magnitude'], ['share'], ['currency'], ['none'], ['magnitude', 'sum'], ['growth', 'share'], ['magnitude'],
];

function esc(s: string): string {
  return s.split('&').join('&amp;').split('<').join('&lt;');
}

export function toHtml(deck: EvalDeck): string {
  const secs = deck.pages.map(p => `<section><h1>${esc(p.lines[0])}</h1>${p.lines.slice(1).map(l => `<p>${esc(l)}</p>`).join('')}</section>`).join('\n');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:0}
section{padding:28mm;break-after:page;font-family:Helvetica,"Apple SD Gothic Neo";font-size:22pt}h1{font-size:32pt}</style></head><body>${secs}</body></html>`;
}

export function buildAll(): EvalDeck[] {
  return PLAN.map((err, k) => {
    const rand = rng(1000 + k);
    return k < 10 ? enDeck(k, err, rand) : koDeck(k, err, rand);
  });
}

if (process.argv[1]?.endsWith('generate.ts')) {
  mkdirSync('evals/decks', { recursive: true });
  for (const deck of buildAll()) {
    writeFileSync(`evals/decks/${deck.id}.json`, JSON.stringify(deck, null, 2));
    writeFileSync(`evals/decks/${deck.id}.html`, toHtml(deck));
  }
  console.log('wrote 20 decks');
}
