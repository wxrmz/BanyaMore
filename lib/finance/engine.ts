import { BUSINESS } from '#finance-business';
import { BANYA_MORE_FINANCE_SOLD_ITEM_ENTRIES, bathRevenueRowById, isKppChecksTitle } from '../yclientsFinanceConfig.ts';
import {
  DEFAULT_ARTICLE_RULES,
  type ArticleRule,
  type CommentRule,
  type FinancePayment,
  type MappingStatus,
} from './defaultMapping.ts';
import {
  DEFAULT_FINANCE_ROWS,
  FINANCE_BLOCKS,
  SOLD_ITEMS_ROW,
  TRANSFER_ROW,
  type FinanceBlockId,
  type FinanceRowDef,
} from './structure.ts';

export type FinanceTx = {
  id?: number;
  date?: string;
  amount?: number | string;
  deleted?: boolean;
  record_id?: number;
  visit_id?: number;
  document_id?: number;
  sold_item_id?: number;
  sold_item_type?: string | null;
  comment?: string;
  expense?: { id?: number | string; title?: string; type?: number };
  account?: { id?: number; title?: string; is_cash?: boolean };
};
export type FinanceRecord = {
  id?: number;
  visit_id?: number;
  staff_id?: number;
  datetime?: string;
  deleted?: boolean;
  attendance?: number;
  visit_attendance?: number;
  services?: Array<{ id?: number; title?: string }>;
  goods_transactions?: Array<{ id?: number; good_id?: number; title?: string }>;
};

export type FinanceMappingStore = {
  articles: Record<string, { row: string; basis?: string; commentRules?: CommentRule[]; payment?: FinancePayment }>;
  items: Record<string, string>;
  customRows: FinanceRowDef[];
  accounts: Record<string, FinancePayment>;
  updatedAt?: string;
};
export const EMPTY_MAPPING_STORE: FinanceMappingStore = { articles: {}, items: {}, customRows: [], accounts: {} };

export type RuleSource = 'default' | 'owner';
export type EffectiveArticleRule = ArticleRule & { source: RuleSource };
export type EffectiveMapping = {
  rows: FinanceRowDef[];
  articles: Record<string, EffectiveArticleRule>;
  rowsByTitle: Map<string, string>;
  items: Map<string, { row: string; source: 'config' | 'owner' }>;
  accounts: Record<string, FinancePayment>;
};

export function resolveMapping(store: FinanceMappingStore = EMPTY_MAPPING_STORE): EffectiveMapping {
  const rows: FinanceRowDef[] = [];
  for (const block of FINANCE_BLOCKS) {
    rows.push(...DEFAULT_FINANCE_ROWS.filter((row) => row.block === block.id));
    rows.push(...store.customRows.filter((row) => row.block === block.id).map((row) => ({ ...row, custom: true })));
  }
  const articles: Record<string, EffectiveArticleRule> = {};
  for (const [id, rule] of Object.entries(DEFAULT_ARTICLE_RULES)) articles[id] = { ...rule, source: 'default' };
  for (const [id, rule] of Object.entries(store.articles)) {
    articles[id] = {
      row: rule.row,
      basis: rule.basis || 'Задано владельцем',
      status: 'confirmed',
      ...(rule.commentRules?.length ? { commentRules: rule.commentRules } : {}),
      ...(rule.payment ? { payment: rule.payment } : {}),
      source: 'owner',
    };
  }
  const items = new Map<string, { row: string; source: 'config' | 'owner' }>(
    BANYA_MORE_FINANCE_SOLD_ITEM_ENTRIES.map(([key, row]) => [key, { row, source: 'config' as const }]),
  );
  for (const [key, row] of Object.entries(store.items)) items.set(key, { row, source: 'owner' });
  const rowsByTitle = new Map(rows.map((row) => [titleKey(row.title), row.key]));
  for (const [title, row] of Object.entries(BUSINESS.titleAliases)) rowsByTitle.set(title, row);
  return { rows, articles, items, rowsByTitle, accounts: { ...store.accounts } };
}

export type Amounts = { cash: number; cashless: number; total: number };
export type FinanceOperation = {
  id: number;
  date: string;
  vladDateTime: string;
  name: string;
  articleId: string;
  articleTitle: string;
  amount: number;
  payment: FinancePayment;
  accountId: number;
  accountTitle: string;
  comment: string;
  source: string;
  recordId: number;
  row: string | null;
  group: string | null;
  itemKey: string | null;
};
export type FinanceReportRow = { key: string; title: string; block: FinanceBlockId | 'unmapped'; custom?: boolean; count: number } & Amounts;
export type FinanceReportBlock = { id: FinanceBlockId | 'unmapped'; title: string; rows: FinanceReportRow[]; totals: Amounts };
export type FinanceTotals = Record<'revenue' | 'fixed' | 'variable' | 'credit' | 'expenses' | 'beforeCredit' | 'unmapped' | 'balance', Amounts>;
export type ArticleStat = {
  id: string;
  titles: string[];
  count: number;
  cash: number;
  cashless: number;
  row: string | null;
  basis: string;
  status: MappingStatus | 'unmapped';
  source: RuleSource | 'none';
  commentRules: CommentRule[];
  payment: FinancePayment | null;
};
export type ItemStat = { key: string; title: string; count: number; cash: number; cashless: number; row: string | null; source: 'config' | 'owner' | 'none' };
export type AccountStat = { id: string; title: string; isCash: boolean | null; payment: FinancePayment; overridden: boolean; count: number };
export type FinanceReport = {
  bathRevenue: Array<{ key: string; title: string; paid: number; kpp: number; gross: number }>;
  from: string;
  to: string;
  blocks: FinanceReportBlock[];
  unmapped: FinanceReportBlock;
  totals: FinanceTotals;
  operations: FinanceOperation[];
  articles: ArticleStat[];
  items: ItemStat[];
  accounts: AccountStat[];
  excluded: { deleted: number; duplicates: number; outOfPeriod: number; transfers: number };
  possibleDuplicates: Array<{ date: string; amount: number; operations: FinanceOperation[] }>;
  warnings: string[];
};

const vladFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Vladivostok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function vladivostokDateTimeOf(value: string | undefined): string {
  const time = Date.parse(value ?? '');
  if (!Number.isFinite(time)) return '';
  const parts = Object.fromEntries(vladFormatter.formatToParts(new Date(time)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

const num = (value: unknown) => {
  const result = Number(value ?? 0);
  return Number.isFinite(result) ? result : 0;
};
const kop = (value: number) => Math.round(value * 100);
const rub = (value: number) => value / 100;
const normalize = (value: string) => value.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
const zero = (): Amounts => ({ cash: 0, cashless: 0, total: 0 });
export const titleKey = (value: string) => normalize(value).replace(/[«»"'„“”.]/g, '').replace(/\s+/g, ' ').trim();

export function articleRuleFor(mapping: EffectiveMapping, articleId: string, title: string): EffectiveArticleRule | undefined {
  if (!articleId) return undefined;
  const byId = mapping.articles[articleId];
  if (byId) return byId;
  const row = title ? mapping.rowsByTitle.get(titleKey(title)) : undefined;
  return row ? { row, basis: 'Название статьи совпадает с названием строки отчёта', status: 'auto', source: 'default' } : undefined;
}

const SALARY_ARTICLE_TYPE = 3;

function possibleDuplicateGroups(transactions: FinanceTx[]) {
  const groups = new Map<string, FinanceTx[]>();
  for (const tx of transactions) {
    if (num(tx.amount) >= 0 || !String(tx.expense?.id ?? '').trim() || num(tx.expense?.type) === SALARY_ARTICLE_TYPE) continue;
    if (typeof tx.account?.is_cash !== 'boolean') continue;
    const key = `${vladivostokDateTimeOf(tx.date).slice(0, 10)}|${kop(num(tx.amount))}`;
    groups.set(key, [...(groups.get(key) ?? []), tx]);
  }
  return [...groups.values()].filter((group) => group.some((tx) => tx.account?.is_cash === true) && group.some((tx) => tx.account?.is_cash === false));
}

export function paymentOf(tx: FinanceTx, mapping: EffectiveMapping, rule?: ArticleRule): FinancePayment {
  const override = mapping.accounts[String(num(tx.account?.id))];
  if (override) return override;
  if (rule?.payment) return rule.payment;
  return tx.account?.is_cash === true ? 'cash' : 'cashless';
}

export function rowByComment(rule: ArticleRule, comment: string): string {
  const text = normalize(comment);
  const match = rule.commentRules?.find((candidate) => candidate.contains && text.includes(normalize(candidate.contains)));
  return match?.row ?? rule.row;
}

type SoldItem = { key: string | null; title: string; row: string | null };

function soldItemOf(tx: FinanceTx, record: FinanceRecord | undefined, mapping: EffectiveMapping): SoldItem {
  const soldId = num(tx.sold_item_id);
  const type = (tx.sold_item_type ?? '').trim().toLowerCase();
  const fromKey = (key: string, title: string): SoldItem => ({ key, title, row: mapping.items.get(key)?.row ?? null });
  if (type === 'service' && soldId) {
    return fromKey(`service:${soldId}`, record?.services?.find((item) => num(item.id) === soldId)?.title?.trim() || `Услуга ${soldId}`);
  }
  if (type === 'good' && soldId) return fromKey(`good:${soldId}`, `Товар ${soldId}`);
  if (type === 'goods_transaction' && soldId) {
    const sale = record?.goods_transactions?.find((item) => num(item.id) === soldId);
    const goodId = num(sale?.good_id);
    if (goodId) return fromKey(`good:${goodId}`, sale?.title?.trim() || `Товар ${goodId}`);
    return { key: `goods_transaction:${soldId}`, title: 'Продажа товара (запись не найдена)', row: null };
  }
  const rows = new Set((record?.services ?? []).flatMap((service) => {
    const row = mapping.items.get(`service:${num(service.id)}`)?.row;
    return row ? [row] : [];
  }));
  return { key: null, title: tx.expense?.title?.trim() || 'Доход', row: rows.size === 1 ? [...rows][0] : null };
}

function pairedTransferIds(transactions: FinanceTx[]) {
  const groups = new Map<string, FinanceTx[]>();
  for (const tx of transactions) {
    if (String(tx.expense?.id ?? '').trim()) continue;
    const key = `${tx.date}|${Math.abs(kop(num(tx.amount)))}`;
    groups.set(key, [...(groups.get(key) ?? []), tx]);
  }
  const ids = new Set<FinanceTx>();
  for (const group of groups.values()) {
    const positive = group.filter((tx) => num(tx.amount) > 0);
    const negative = group.filter((tx) => num(tx.amount) < 0);
    const pairs = Math.min(positive.length, negative.length);
    positive.slice(0, pairs).forEach((tx) => ids.add(tx));
    negative.slice(0, pairs).forEach((tx) => ids.add(tx));
  }
  return ids;
}

const sourceOf = (tx: FinanceTx) => {
  const record = num(tx.record_id);
  const visit = num(tx.visit_id);
  if (record) return `Запись #${record}${visit ? `, визит #${visit}` : ''}`;
  if (num(tx.document_id)) return `Документ #${num(tx.document_id)}`;
  return 'Ручная операция';
};

export function buildFinanceReport({
  from,
  to,
  transactions,
  records,
  mapping,
  kpp = [],
  warnings = [],
}: {
  from: string;
  to: string;
  transactions: FinanceTx[];
  records: Map<number, FinanceRecord>;
  mapping: EffectiveMapping;
  kpp?: Array<{ recordId: number; visitId: number; date: string; amount: number; revenueRow: string }>;
  warnings?: string[];
}): FinanceReport {
  const rowDefs = new Map(mapping.rows.map((row) => [row.key, row]));
  const excluded = { deleted: 0, duplicates: 0, outOfPeriod: 0, transfers: 0 };
  const seen = new Set<string>();
  const inPeriod: FinanceTx[] = [];
  transactions.forEach((tx, index) => {
    if (tx.deleted === true) { excluded.deleted += 1; return; }
    const id = num(tx.id);
    const key = id ? `id:${id}` : `n:${index}`;
    if (seen.has(key)) { excluded.duplicates += 1; return; }
    seen.add(key);
    const day = vladivostokDateTimeOf(tx.date).slice(0, 10);
    if (!day || day < from || day > to) { excluded.outOfPeriod += 1; return; }
    inPeriod.push(tx);
  });
  const pairedTransfers = pairedTransferIds(inPeriod);

  const articleStats = new Map<string, { titles: Set<string>; count: number; cash: number; cashless: number }>();
  const itemStats = new Map<string, { title: string; count: number; cash: number; cashless: number }>();
  const accountStats = new Map<string, { title: string; isCash: boolean | null; count: number }>();
  const operations: FinanceOperation[] = [];
  const ledger = { cash: 0, cashless: 0 };

  const titleRules = new Map<string, EffectiveArticleRule>();
  for (const tx of inPeriod) {
    const amount = kop(num(tx.amount));
    if (!amount) continue;
    const articleId = String(tx.expense?.id ?? '').trim();
    const articleTitle = tx.expense?.title?.trim() || (articleId ? `Статья ${articleId}` : 'Без статьи');
    const rule = articleRuleFor(mapping, articleId, tx.expense?.title?.trim() ?? '');
    if (rule && !mapping.articles[articleId]) titleRules.set(articleId, rule);
    const payment = paymentOf(tx, mapping, rule);
    const accountId = String(num(tx.account?.id));
    const account = accountStats.get(accountId) ?? { title: tx.account?.title?.trim() || 'Без кассы', isCash: typeof tx.account?.is_cash === 'boolean' ? tx.account.is_cash : null, count: 0 };
    account.count += 1;
    accountStats.set(accountId, account);

    const stat = articleStats.get(articleId) ?? { titles: new Set<string>(), count: 0, cash: 0, cashless: 0 };
    stat.titles.add(articleTitle);
    stat.count += 1;
    stat[payment] += amount;
    articleStats.set(articleId, stat);

    if (rule?.row === TRANSFER_ROW || (!articleId && pairedTransfers.has(tx))) { excluded.transfers += 1; continue; }

    ledger[payment] += amount;
    const comment = tx.comment?.trim() ?? '';
    let row: string | null = null;
    let name = articleTitle;
    let itemKey: string | null = null;
    if (rule?.row === SOLD_ITEMS_ROW) {
      const item = soldItemOf(tx, records.get(num(tx.record_id)), mapping);
      row = item.row;
      name = item.title;
      itemKey = item.key;
      if (item.key) {
        const itemStat = itemStats.get(item.key) ?? { title: item.title, count: 0, cash: 0, cashless: 0 };
        itemStat.count += 1;
        itemStat[payment] += amount;
        itemStats.set(item.key, itemStat);
      }
    } else if (amount < 0 && isKppChecksTitle(articleTitle)) {
      row = 'fixed.kpp_checks';
    } else if (rule) {
      row = rowByComment(rule, comment);
    }
    if (row && !rowDefs.has(row)) row = null;

    operations.push({
      id: num(tx.id),
      date: tx.date ?? '',
      vladDateTime: vladivostokDateTimeOf(tx.date),
      name,
      articleId,
      articleTitle,
      amount: rub(amount),
      payment,
      accountId: num(tx.account?.id),
      accountTitle: account.title,
      comment,
      source: sourceOf(tx),
      recordId: num(tx.record_id),
      row,
      group: row ? null : itemKey ? `item:${itemKey}` : `article:${articleId || 'none'}`,
      itemKey,
    });
  }

  const kppByBath = new Map<string, number>();
  const manualChecks = inPeriod.filter((tx) => num(tx.amount) < 0 && isKppChecksTitle(tx.expense?.title)
    && paymentOf(tx, mapping, articleRuleFor(mapping, String(tx.expense?.id ?? ''), tx.expense?.title ?? '')) === 'cashless');
  for (const [index, check] of kpp.entries()) {
    const date = vladivostokDateTimeOf(check.date);
    if (date.slice(0, 10) < from || date.slice(0, 10) > to || ![200, 400, 600, 800].includes(check.amount)) continue;
    const match = manualChecks.findIndex((tx) => kop(num(tx.amount)) === -kop(check.amount)
      && ((check.recordId > 0 && num(tx.record_id) === check.recordId) || (check.visitId > 0 && num(tx.visit_id) === check.visitId)));
    const op: FinanceOperation = {
      id: -2 * index - 1, recordId: check.recordId, date: check.date, vladDateTime: date,
      name: `Акция ${check.amount} КПП`, articleId: '', articleTitle: 'Чеки КПП',
      amount: check.amount, payment: 'cashless', accountId: 0, accountTitle: 'Расчёт КПП',
      comment: '', source: 'Лояльность YCLIENTS', row: check.revenueRow, group: null, itemKey: null,
    };
    kppByBath.set(check.revenueRow, (kppByBath.get(check.revenueRow) ?? 0) + kop(check.amount));
    operations.push(op);
    if (match >= 0) {
      ledger.cashless += kop(check.amount);
      manualChecks.splice(match, 1);
    }
    else operations.push({ ...op, id: op.id - 1, amount: -op.amount, row: 'fixed.kpp_checks' });
  }

  const sums = new Map<string, Amounts & { count: number }>();
  const add = (key: string, op: FinanceOperation, sign: number) => {
    const current = sums.get(key) ?? { ...zero(), count: 0 };
    const value = kop(op.amount) * sign;
    current[op.payment] += value;
    current.total += value;
    current.count += 1;
    sums.set(key, current);
  };
  const unmappedTitles = new Map<string, string>();
  for (const op of operations) {
    if (op.row) add(op.row, op, rowDefs.get(op.row)?.block === 'revenue' ? 1 : -1);
    else if (op.group) {
      add(`unmapped:${op.group}`, op, 1);
      unmappedTitles.set(op.group, op.itemKey ? `${op.name} (${op.itemKey})` : `${op.articleTitle}${op.articleId ? ` (ID ${op.articleId})` : ''}`);
    }
  }
  const toRub = (value: Amounts): Amounts => ({ cash: rub(value.cash), cashless: rub(value.cashless), total: rub(value.total) });
  const sumRows = (list: FinanceReportRow[]): Amounts => toRub(list.reduce((acc, row) => ({
    cash: acc.cash + kop(row.cash),
    cashless: acc.cashless + kop(row.cashless),
    total: acc.total + kop(row.total),
  }), zero()));

  const blocks: FinanceReportBlock[] = FINANCE_BLOCKS.map((block) => {
    const rows = mapping.rows.filter((row) => row.block === block.id).map((row) => {
      const value = sums.get(row.key) ?? { ...zero(), count: 0 };
      return { key: row.key, title: row.title, block: row.block, ...(row.custom ? { custom: true } : {}), count: value.count, ...toRub(value) };
    });
    return { id: block.id, title: block.title, rows, totals: sumRows(rows) };
  });
  const unmappedRows: FinanceReportRow[] = [...unmappedTitles].map(([group, title]) => {
    const value = sums.get(`unmapped:${group}`) ?? { ...zero(), count: 0 };
    return { key: `unmapped:${group}`, title, block: 'unmapped' as const, count: value.count, ...toRub(value) };
  }).sort((left, right) => Math.abs(right.total) - Math.abs(left.total));
  const unmapped: FinanceReportBlock = { id: 'unmapped', title: 'Нераспределённые операции', rows: unmappedRows, totals: sumRows(unmappedRows) };

  const block = (id: FinanceBlockId) => blocks.find((item) => item.id === id)?.totals ?? zero();
  const combine = (...parts: Array<[Amounts, number]>): Amounts => toRub(parts.reduce((acc, [value, sign]) => ({
    cash: acc.cash + kop(value.cash) * sign,
    cashless: acc.cashless + kop(value.cashless) * sign,
    total: acc.total + kop(value.total) * sign,
  }), zero()));
  const revenue = block('revenue');
  const fixed = block('fixed');
  const variable = block('variable');
  const credit = block('credit');
  const expenses = combine([fixed, 1], [variable, 1], [credit, 1]);
  const totals: FinanceTotals = {
    revenue,
    fixed,
    variable,
    credit,
    expenses,
    beforeCredit: combine([revenue, 1], [fixed, -1], [variable, -1]),
    unmapped: unmapped.totals,
    balance: combine([revenue, 1], [expenses, -1], [unmapped.totals, 1]),
  };

  if (kop(totals.balance.cash) !== ledger.cash || kop(totals.balance.cashless) !== ledger.cashless
    || kop(totals.balance.total) !== ledger.cash + ledger.cashless) {
    throw new Error('Итог отчёта расходится с суммой операций по кассам.');
  }

  const articleIds = new Set([...articleStats.keys(), ...Object.keys(mapping.articles)]);
  const articles: ArticleStat[] = [...articleIds].map((id): ArticleStat => {
    const stat = articleStats.get(id);
    const rule = id ? mapping.articles[id] ?? titleRules.get(id) : undefined;
    return {
      id,
      titles: stat ? [...stat.titles] : [],
      count: stat?.count ?? 0,
      cash: rub(stat?.cash ?? 0),
      cashless: rub(stat?.cashless ?? 0),
      row: rule?.row ?? null,
      basis: rule?.basis ?? (id ? 'Нет правила — операции в блоке «Нераспределённые»' : 'Операции без статьи: парные — переводы между кассами, остальные нераспределены'),
      status: rule?.status ?? 'unmapped',
      source: rule?.source ?? 'none',
      commentRules: rule?.commentRules ?? [],
      payment: rule?.payment ?? null,
    };
  }).sort((left, right) => (right.count ? 1 : 0) - (left.count ? 1 : 0) || Math.abs(right.cash + right.cashless) - Math.abs(left.cash + left.cashless));
  const items: ItemStat[] = [...itemStats].map(([key, stat]): ItemStat => ({
    key,
    title: stat.title,
    count: stat.count,
    cash: rub(stat.cash),
    cashless: rub(stat.cashless),
    row: mapping.items.get(key)?.row ?? null,
    source: mapping.items.get(key)?.source ?? 'none',
  })).sort((left, right) => (left.row ? 1 : 0) - (right.row ? 1 : 0) || (right.cash + right.cashless) - (left.cash + left.cashless));
  const accounts: AccountStat[] = [...accountStats].map(([id, stat]) => ({
    id,
    title: stat.title,
    isCash: stat.isCash,
    payment: mapping.accounts[id] ?? (stat.isCash === true ? 'cash' : 'cashless'),
    overridden: Boolean(mapping.accounts[id]),
    count: stat.count,
  }));

  const operationById = new Map(operations.map((op) => [op.id, op]));
  const possibleDuplicates = possibleDuplicateGroups(inPeriod).map((group) => ({
    date: vladivostokDateTimeOf(group[0].date).slice(0, 10),
    amount: Math.abs(num(group[0].amount)),
    operations: group.flatMap((tx) => operationById.get(num(tx.id)) ?? []),
  })).filter((group) => group.operations.length > 1).sort((left, right) => left.date.localeCompare(right.date));

  const bathRevenue = Object.values(bathRevenueRowById).map(key => {
    const gross = sums.get(key)?.total ?? 0;
    const kpp = kppByBath.get(key) ?? 0;
    return { key, title: rowDefs.get(key)?.title ?? key, paid: rub(gross - kpp), kpp: rub(kpp), gross: rub(gross) };
  });
  return { from, to, blocks, unmapped, totals, operations, articles, items, accounts, excluded, possibleDuplicates, warnings, bathRevenue };
}

export function operationsForCell(report: FinanceReport, cell: string, payment: FinancePayment | 'all' = 'all') {
  const blockOf = new Map(report.blocks.flatMap((block) => block.rows.map((row) => [row.key, block.id] as const)));
  const inBlocks = (op: FinanceOperation, ids: string[]) => Boolean(op.row && ids.includes(blockOf.get(op.row) ?? ''));
  const [scope, ...rest] = cell.split(':');
  const value = rest.join(':');
  const match = (op: FinanceOperation) => {
    switch (scope) {
      case 'row': return op.row === value;
      case 'unmapped': return value ? op.group === value : op.row === null;
      case 'block': return inBlocks(op, [value]);
      case 'total':
        if (value === 'expenses') return inBlocks(op, ['fixed', 'variable', 'credit']);
        if (value === 'beforeCredit') return inBlocks(op, ['revenue', 'fixed', 'variable']);
        if (value === 'unmapped') return op.row === null;
        if (value === 'balance') return true;
        return inBlocks(op, [value]);
      default: return false;
    }
  };
  return report.operations.filter((op) => match(op) && (payment === 'all' || op.payment === payment));
}

export function cellSign(report: FinanceReport, cell: string): 1 | -1 {
  const [scope, ...rest] = cell.split(':');
  const value = rest.join(':');
  const expense = (block: string | undefined) => block === 'fixed' || block === 'variable' || block === 'credit';
  if (scope === 'row') return expense(report.blocks.find((block) => block.rows.some((row) => row.key === value))?.id) ? -1 : 1;
  if (scope === 'block') return expense(value) ? -1 : 1;
  if (scope === 'total') return expense(value) || value === 'expenses' ? -1 : 1;
  return 1;
}

export function cellSumOf(report: FinanceReport, cell: string, operations: FinanceOperation[]) {
  return rub(operations.reduce((acc, op) => acc + kop(op.amount), 0) * cellSign(report, cell)) || 0;
}
