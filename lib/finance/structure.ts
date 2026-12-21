import { BUSINESS } from '#finance-business';
import { SOLD_ITEMS_ROW, TRANSFER_ROW, type FinanceBlockId } from './businessProfile.ts';

export type { FinanceBlockId };
export type FinanceRowDef = { key: string; title: string; block: FinanceBlockId; custom?: boolean };

export const FINANCE_BLOCKS: ReadonlyArray<{ id: FinanceBlockId; title: string }> = [
  { id: 'revenue', title: 'Выручка' },
  { id: 'fixed', title: 'Постоянные расходы' },
  { id: 'variable', title: 'Переменные расходы' },
  { id: 'credit', title: 'Кредиты' },
];

const rows = (block: FinanceBlockId, list: Array<[string, string]>): FinanceRowDef[] =>
  list.map(([key, title]) => ({ key: `${block}.${key}`, title, block }));

export const DEFAULT_FINANCE_ROWS: ReadonlyArray<FinanceRowDef> = FINANCE_BLOCKS.flatMap(({ id }) => rows(id, BUSINESS.rows[id]));

export { SOLD_ITEMS_ROW, TRANSFER_ROW };
