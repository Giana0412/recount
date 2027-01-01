// Pure helpers, kept apart so tests need no PDF worker.
export interface Item { str: string; x: number; y: number; w?: number; h?: number }

/** pdfjs text items -> our items (skips marked-content entries). */
export function fromTextContent(items: readonly unknown[]): Item[] {
  const out: Item[] = [];
  for (const it of items as { str?: string; transform?: number[]; width?: number; height?: number }[]) {
    if (typeof it.str !== 'string' || !it.transform) continue;
    out.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.abs(it.transform[3]) });
  }
  return out;
}

/**
 * Group text items into visual lines by y, order by x, and put a space between
 * pieces only where the page shows a gap (PDFs often split "3,002" and "억원").
 */
export function toLines(items: Item[], tol = 3): string[] {
  const sorted = [...items].filter(i => i.str.length).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Item[][] = [];
  for (const it of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last[0].y - it.y) <= tol) last.push(it);
    else lines.push([it]);
  }
  return lines
    .map(l => {
      l.sort((a, b) => a.x - b.x);
      let s = '';
      let prev: Item | undefined;
      for (const it of l) {
        if (prev && s && !/\s$/.test(s) && !/^\s/.test(it.str)) {
          // without widths we cannot tell, so keep the old behaviour: a space
          const gap = prev.w === undefined ? Infinity : it.x - (prev.x + prev.w);
          if (gap > 0.15 * (it.h || prev.h || 10)) s += ' ';
        }
        s += it.str;
        prev = it;
      }
      return s.replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean);
}
