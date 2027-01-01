// A made-up three-page deck with two planted errors, for the demo button.
import type { PageText } from './engine/mentions';

export const SAMPLE_PAGES: PageText[] = [
  { page: 1, lines: [
    'Harbour Tea Co. — FY2026 review',
    'Revenue HKD 48.0M, up 20% from HKD 41.0M in FY2025',
    'Stores 12, average revenue per store HKD 4.0M',
  ]},
  { page: 2, lines: [
    'Revenue by channel',
    'Retail HKD 30.5M',
    'Online HKD 12.3M',
    'Wholesale HKD 5.2M',
    'Total HKD 48.0M',
    'Online share of revenue 25.6%',
  ]},
  { page: 3, lines: [
    'Outlook',
    'FY2026 revenue of HKD 480M gives us room to open 4 new stores',
  ]},
];

// What the model returns for this deck (ids from findMentions on SAMPLE_PAGES).
export const SAMPLE_CLAIMS = {
  claims: [
    { kind: 'growth', result: 'p1-n2', operands: ['p1-n1', 'p1-n3'], note: 'Revenue HKD 48.0M, up 20% from HKD 41.0M' },
    { kind: 'sum', result: 'p2-n4', operands: ['p2-n1', 'p2-n2', 'p2-n3'], note: 'Total HKD 48.0M' },
    { kind: 'share', result: 'p2-n5', operands: ['p2-n2', 'p2-n4'], note: 'Online share of revenue 25.6%' },
    { kind: 'ratio', result: 'p1-n5', operands: ['p1-n1', 'p1-n4'], note: 'average revenue per store HKD 4.0M' },
    { kind: 'same', result: 'p1-n1', operands: ['p2-n4', 'p3-n1'], note: 'FY2026 revenue' },
  ],
};
