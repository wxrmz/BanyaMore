export type ReportImageKind = 'finance' | 'expenses' | 'checks';
export type ReportImageRow = { label: string; amount: string; comment?: string };
export type ReportImageLayout = {
  width: number;
  height: number;
  rows: Array<{ y: number; height: number; lines: string[]; commentLines: string[] }>;
};

const family = 'Inter, system-ui, sans-serif';

export const REPORT_IMAGE_SPECS = {
  finance: {
    width: 446, cardX: 20, cardRight: 426, textX: 38, textRight: 410,
    cardTop: 218, header: 35, padTop: 27, padBottom: 0, total: 83, bottom: 149,
    rowTop: 29.5, rowPad: 59, line: 24, commentLine: 0, wrap: false,
    title: 'Финансовые итоги', headerFont: `700 19px ${family}`,
    labelFont: `500 19px ${family}`, amountFont: `700 19px ${family}`, commentFont: `500 12px ${family}`,
  },
  expenses: {
    width: 452, cardX: 16, cardRight: 436, textX: 34, textRight: 418,
    cardTop: 18, header: 37, padTop: 27, padBottom: 12, total: 53, bottom: 79,
    rowTop: 8, rowPad: 25, line: 24, commentLine: 21, wrap: true,
    title: 'Расшифровка расходов', headerFont: `700 20px ${family}`,
    labelFont: `500 17px ${family}`, amountFont: `700 17px ${family}`, commentFont: `500 12px ${family}`,
  },
  checks: {
    width: 453, cardX: 22, cardRight: 431, textX: 38, textRight: 416,
    cardTop: 25, header: 36, padTop: 4, padBottom: 3, total: 50, bottom: 46,
    rowTop: 10.5, rowPad: 21, line: 22, commentLine: 21, wrap: true,
    title: 'Чеки', headerFont: `700 19px ${family}`,
    labelFont: `500 17px ${family}`, amountFont: `700 17px ${family}`, commentFont: `500 12px ${family}`,
  },
} as const;

export const REPORT_AMOUNT_GAP = 16;

export function wrapText(value: string, width: number, font: string, measure: (text: string, font: string) => number) {
  const lines: string[] = [];
  let line = '';
  for (const word of value.split(/[ \t\n]+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next, font) <= width) { line = next; continue; }
    if (line) lines.push(line);
    line = '';
    for (const character of word) {
      if (line && measure(line + character, font) > width) { lines.push(line); line = ''; }
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

export function reportImageLayout(
  kind: ReportImageKind,
  rows: ReportImageRow[],
  measure: (text: string, font: string) => number,
): ReportImageLayout {
  const spec = REPORT_IMAGE_SPECS[kind];
  const inner = spec.textRight - spec.textX;
  let y = spec.cardTop + spec.header + spec.padTop;
  const body = rows.slice(0, -1).map((row) => {
    const labelWidth = inner - measure(row.amount, spec.amountFont) - REPORT_AMOUNT_GAP;
    const lines = spec.wrap ? wrapText(row.label, labelWidth, spec.labelFont, measure) : [row.label];
    const commentLines = row.comment && spec.commentLine ? wrapText(row.comment, inner, spec.commentFont, measure) : [];
    const height = spec.rowPad + lines.length * spec.line + commentLines.length * spec.commentLine;
    const placed = { y, height, lines, commentLines };
    y += height;
    return placed;
  });
  y += spec.padBottom;
  const last = rows.at(-1);
  const total = last ? [{ y, height: spec.total, lines: [last.label], commentLines: [] }] : [];
  return { width: spec.width, height: y + spec.total + spec.bottom, rows: [...body, ...total] };
}
