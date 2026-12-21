import { BUSINESS } from '#finance-business';
import type { Amounts, FinanceReport, FinanceReportBlock } from './engine.ts';

export type SheetSource = Pick<FinanceReport, 'from' | 'to' | 'blocks' | 'unmapped' | 'totals'>;
export type SheetRowKind = 'title' | 'block' | 'row' | 'total' | 'summary';
export type SheetRow = {
  key: string;
  kind: SheetRowKind;
  title: string;
  fill: string;
  large?: boolean;
  number?: number;
  block?: FinanceReportBlock['id'];
  amounts?: Amounts;
  previous?: Amounts;
};

export const SHEET_HEAD_FILL = '#000000';
export const SHEET_COLUMNS = ['НАЛ', 'Б/Н', 'Всего'];
export const SHEET_FOOTER = 'ФОРМА ОПЛАТЫ';

const PALETTE: Record<FinanceReportBlock['id'], string> = {
  revenue: '#E2EFDA',
  fixed: '#FFF2CC',
  variable: '#FFE699',
  credit: '#FFACA6',
  unmapped: '#D9D9D9',
};

export const numberedTitle = (row: SheetRow) =>
  row.number ? `${row.number}. ${row.title}` : row.title;

const LABELS: ReadonlyArray<[string, string]> = BUSINESS.sheetLabels;
const LABEL = new Map(LABELS);
export const financeSheetLabel = (key: string, title: string) => LABEL.get(key) ?? title;
const ORDER = new Map(LABELS.map(([key], index) => [key, index]));

const negate = (value: Amounts): Amounts => ({ cash: -value.cash, cashless: -value.cashless, total: -value.total });
const isExpense = (id: FinanceReportBlock['id']) => id === 'fixed' || id === 'variable' || id === 'credit';

export const isWholeMonth = (from: string, to: string) => {
  const [year, month] = from.split('-').map(Number);
  return from.endsWith('-01') && to === `${from.slice(0, 8)}${new Date(Date.UTC(year, month, 0)).getUTCDate()}`;
};

const ruDate = (iso: string) => iso.split('-').reverse().join('.');

export function sheetTitle(from: string, to: string) {
  if (!isWholeMonth(from, to)) return `${ruDate(from)} — ${ruDate(to)}`;
  return new Intl.DateTimeFormat('ru-RU', { month: 'long', timeZone: 'UTC' }).format(new Date(`${from}T00:00:00Z`)).toLocaleUpperCase('ru-RU');
}

const blockList = (report: SheetSource) => [...report.blocks, ...(report.unmapped.rows.length ? [report.unmapped] : [])];

const sheetBlocks = (report: SheetSource) => blockList(report).map((block) => {
  const sign = isExpense(block.id) ? negate : (value: Amounts) => value;
  const rows = block.rows
    .map((row, index) => ({ row, index, order: ORDER.get(row.key) ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map(({ row }) => ({ key: row.key, title: LABEL.get(row.key) ?? row.title, amounts: sign(row) }));
  return { id: block.id, title: block.title, rows, totals: sign(block.totals) };
});

export function financeSheet(report: SheetSource, previous?: SheetSource | null) {
  const before = new Map<string, Amounts>();
  if (previous) {
    for (const block of sheetBlocks(previous)) {
      before.set(`block:${block.id}`, block.totals);
      block.rows.forEach((row) => before.set(`row:${block.id}:${row.key}`, row.amounts));
    }
    before.set('total:expenses', negate(previous.totals.expenses));
    before.set('total:balance', previous.totals.balance);
  }
  const rows: SheetRow[] = [];
  const push = (row: SheetRow) => rows.push(previous && row.amounts ? { ...row, previous: before.get(row.key) ?? { cash: 0, cashless: 0, total: 0 } } : row);
  for (const block of sheetBlocks(report)) {
    const palette = PALETTE[block.id];
    push({ key: `head:${block.id}`, kind: 'block', block: block.id, title: block.title.toLocaleUpperCase('ru-RU'), fill: palette, large: block.id === 'revenue' });
    block.rows.forEach((row, index) => push({ key: `row:${block.id}:${row.key}`, kind: 'row', block: block.id, title: row.title, number: index + 1, fill: '#FFFFFF', amounts: row.amounts }));
    push({ key: `block:${block.id}`, kind: 'total', block: block.id, title: 'ИТОГО', fill: palette, amounts: block.totals });
  }
  push({ key: 'total:expenses', kind: 'summary', title: 'Общие расходы', fill: '#FFD966', amounts: negate(report.totals.expenses) });
  push({
    key: 'total:balance',
    kind: 'summary',
    title: 'ДОХОД',
    fill: '#C0FA91',
    amounts: report.totals.balance,
  });
  return { title: sheetTitle(report.from, report.to), rows };
}
