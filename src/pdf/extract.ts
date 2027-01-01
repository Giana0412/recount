// Read a PDF in the browser, page by page. The file never leaves the device.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PageText } from '../engine/mentions';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

import { toLines, fromTextContent } from './toLines';

export async function extractPages(file: ArrayBuffer): Promise<PageText[]> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(file) }).promise;
  const pages: PageText[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const items = fromTextContent(tc.items);
    pages.push({ page: i, lines: toLines(items) });
  }
  return pages;
}
