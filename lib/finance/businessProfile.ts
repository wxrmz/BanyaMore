export type FinanceBlockId = 'revenue' | 'fixed' | 'variable' | 'credit';
export type FinancePayment = 'cash' | 'cashless';
export type MappingStatus = 'confirmed' | 'auto' | 'ambiguous';
export type CommentRule = { contains: string; row: string };
export type ArticleRule = {
  row: string;
  basis: string;
  status: MappingStatus;
  commentRules?: CommentRule[];
  payment?: FinancePayment;
};

export const SOLD_ITEMS_ROW = '@sold_items';
export const TRANSFER_ROW = '@transfer';

export const auto = (row: string, basis: string, extra: Partial<ArticleRule> = {}): ArticleRule => ({ row, basis, status: 'auto', ...extra });
export const confirmed = (row: string, basis: string, extra: Partial<ArticleRule> = {}): ArticleRule => ({ row, basis, status: 'confirmed', ...extra });
export const card = (row: string): CommentRule[] => [{ contains: 'карт', row }];

export type FinanceBusinessProfile = {
  rows: Record<FinanceBlockId, Array<[key: string, title: string]>>;
  articles: Record<string, ArticleRule>;
  sheetLabels: Array<[rowKey: string, label: string]>;
  titleAliases: Record<string, string>;
  hiddenWhenEmpty: string[];
};
