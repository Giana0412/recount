// Every eval deck, printed to PDF and read back, must give the same numbers and ids.
import { it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { toLines, fromTextContent } from '../src/pdf/toLines';
import { findMentions, type PageText } from '../src/engine/mentions';
import { buildAll } from './generate';

it.each(buildAll().map(d => [d.id, d] as const))('deck %s survives the PDF round trip', async (id, deck) => {
  const path = `evals/decks/${id}.pdf`;
  if (!existsSync(path)) return; // PDFs are built by scripts/build-eval-pdfs.sh
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)) }).promise;
  const pages: PageText[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    const items = fromTextContent(tc.items);
    pages.push({ page: i, lines: toLines(items) });
  }
  expect(findMentions(pages).map(m => `${m.id} ${m.raw}`)).toEqual(findMentions(deck.pages).map(m => `${m.id} ${m.raw}`));
});
