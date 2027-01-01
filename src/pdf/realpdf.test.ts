// Reads the fixture PDF with the same line grouping the browser uses,
// and checks that the numbers (and their ids) match the sample deck.
import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { toLines, fromTextContent } from './toLines';
import { findMentions, type PageText } from '../engine/mentions';
import { SAMPLE_PAGES } from '../sample';

it('fixture PDF yields the same mentions as the sample deck', async () => {
  const data = new Uint8Array(readFileSync('fixtures/sample-deck.pdf'));
  const doc = await pdfjs.getDocument({ data }).promise;
  const pages: PageText[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    const items = fromTextContent(tc.items);
    pages.push({ page: i, lines: toLines(items) });
  }
  const got = findMentions(pages).map(m => `${m.id} ${m.raw}`);
  const want = findMentions(SAMPLE_PAGES).map(m => `${m.id} ${m.raw}`);
  expect(got).toEqual(want);
});
