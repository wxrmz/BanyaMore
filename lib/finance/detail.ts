import { BUSINESS } from '#finance-business';
import { financeSheetLabel, isWholeMonth, sheetTitle } from './sheet.ts';
import type { FinanceReport } from './engine.ts';

export const EXPENSE_COLUMNS = ['Дата и время', 'Операция', 'Статья YCLIENTS', 'ID статьи', 'Сумма, ₽', 'Оплата', 'Касса', 'Комментарий', 'Источник', 'ID операции'];
export const INCOME_COLUMNS = ['НАИМЕНОВАНИЕ', 'мб', 'бб', 'бб2', 'итого'];

const groupLabels: Record<string, string> = {
  'variable.statement': 'ПО ВЫПИСКЕ ИЗ ЛИЦ. СЧЕТА',
  'variable.construction': 'Строительные работы по Н.У',
  'variable.materials': 'ЗАКУП МАТЕРИАЛОВ',
  'variable.equipment_purchase': 'ЗАКУП ОБОРУДОВАНИЯ',
};

export function detailTitle(from: string, to: string, short = false) {
  const title = sheetTitle(from, to);
  if (!isWholeMonth(from, to)) return title;
  if (!short) return `${title} ${from.slice(0, 4)}`;
  const month = new Intl.DateTimeFormat('ru-RU', { month: 'short', timeZone: 'UTC' }).format(new Date(from));
  return `${month.replace(/\.$/, '')}.${from.slice(2, 4)}`;
}

export function variableExpenseGroups(report: Pick<FinanceReport, 'blocks' | 'operations'>) {
  const rows = report.blocks.find((block) => block.id === 'variable')?.rows ?? [];
  const groups = new Map(rows.map((row) => [row.key, {
    key: row.key,
    title: groupLabels[row.key] ?? financeSheetLabel(row.key, row.title).toLocaleUpperCase('ru-RU'),
    total: -row.total || 0,
    operations: [] as FinanceReport['operations'],
  }]));
  for (const operation of report.operations) {
    if (operation.row) groups.get(operation.row)?.operations.push(operation);
  }
  for (const group of groups.values()) {
    group.operations.sort((a, b) => a.vladDateTime.localeCompare(b.vladDateTime) || a.id - b.id);
  }
  return [...groups.values()].filter((group) => group.operations.length);
}

const copyTo = (value: number) => Math.round(value * 100) / 100;
const split = (value: number) => [copyTo(value / 3), copyTo(value / 3), copyTo(value / 3), value];

export function netIncomeRows(report: Pick<FinanceReport, 'blocks' | 'totals'>) {
  const revenue = report.blocks.find((block) => block.id === 'revenue');
  const fixed = report.blocks.find((block) => block.id === 'fixed');
  const baths = ['revenue.small_bath', 'revenue.big_bath', 'revenue.big_bath_2']
    .map((key) => revenue?.rows.find((row) => row.key === key)?.total ?? 0);
  const other = report.totals.revenue.total - baths.reduce((sum, value) => sum + value, 0);
  const expenses = report.totals.fixed.total;
  const revenueValues = [...baths.map((amount) => copyTo(amount + other / 3)), report.totals.revenue.total];
  return [
    { title: 'ВЫРУЧКА', values: revenueValues, fill: '#F8CBAD' },
    ...(fixed?.rows ?? []).filter((row) => !BUSINESS.hiddenWhenEmpty.includes(row.key) || row.total !== 0 || row.count > 0).map((row) => ({
      title: financeSheetLabel(row.key, row.title), values: split(-row.total), fill: '#FFFFFF',
    })),
    { title: 'ИТОГО РАСХОДОВ', values: split(-expenses), fill: '#FFD966' },
    { title: 'ИТОГО ДОХОД', values: [...baths.map((amount) => copyTo(amount + (other - expenses) / 3)), copyTo(report.totals.revenue.total - expenses)], fill: '#F4B183' },
  ];
}
