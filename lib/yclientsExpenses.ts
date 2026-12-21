import { createHash } from 'node:crypto';
import { shiftIsoDate } from './adminDateRange.ts';
import { vladivostokDate } from './vladivostokTime.ts';
import { parseYclientsTime } from './workerRecords.ts';
import { getTransactions, isInternalTransfer, type RawTransaction } from './yclientsReports.ts';
import { yclientsRequest } from './yclientsApi.ts';
import { YCLIENTS_COMPANY_ID as company } from './yclientsConfig.ts';
import { JournalError } from './yclientsJournal.ts';
import { idOf, localOperationTime, moneyOf, str, YCLIENTS_OPERATION_OFFSET } from './yclientsJournalActions.ts';
import { getYclientsRights, hasYclientsRight } from './yclientsRights.ts';
import { logAdminOperation } from './adminOperationHistory.ts';

const ARTICLE_NAMES = new Map<number, string>([
  [3, 'ЗП персонал'], [253305, 'ЗП истопник'], [253302, 'ЗП повар'], [253308, 'ЗП уборщица'],
  [251652, 'Персонал'], [253311, 'Такси'], [333378, 'Напитки'], [256794, 'Пиво'],
  [267519, 'Закуп продукты'], [251670, 'Откачка'], [251664, 'Вода'], [251667, 'Вода баллон'],
  [267522, 'Бензин'], [334479, 'Уголь'], [251646, 'Бельё'], [272937, 'Пармастер'],
  [255822, 'Возврат предоплат'], [1, 'Закуп материалов'], [283890, 'Закуп хоз. принадлежностей'],
  [334254, 'Веники'], [257526, 'Чеки КПП'], [9, 'Прочие расходы'],
]);

const expenseCashNames = new Map([
  ['наличные', 'Наличные'], ['безналичная оплата', 'Безналичная оплата'],
  ['безналичная оплата терминал', 'Безнал терминал'], ['предоплата наличные', 'Предоплата наличные'],
  ['предоплата перевод на карту', 'Предоплата перевод на карту'], ['общая касса безнал', 'Общая касса безнал'],
]);
export const visitCashNames = ['Предоплата перевод на карту', 'Наличные', 'Наличные терминал', 'Безналичная оплата', 'Безналичная оплата терминал', 'Предоплата наличные'];
const normalized = (string: string) => string.trim().replace(/\.$/, '').toLowerCase();

type Reference = { id: number; title: string };
const rawAccounts = () => yclientsRequest<Reference[]>(`/accounts/${company}`);
const articleReferences = () => yclientsRequest<Reference[]>(`/references/expenses/${company}`);
export async function expenseChoices() {
  const [articles, accounts] = await Promise.all([articleReferences(), rawAccounts()]);
  const byArticle = new Set(articles.map((item) => Number(item.id)));
  return {
    articles: [...ARTICLE_NAMES].flatMap(([id, title]) => byArticle.has(id) ? [{ id, title }] : []),
    accounts: accounts.flatMap((item) => {
      const title = expenseCashNames.get(normalized(item.title));
      return title ? [{ id: Number(item.id), title }] : [];
    }),
  };
}

const txDay = (tx: RawTransaction) => {
  const date = parseYclientsTime(tx.date);
  return date === null ? '' : vladivostokDate(new Date(date));
};
const kopeks = (value: number | undefined) => Math.round((Number(value) || 0) * 100);

export function dailyCashAfterExpenses(transactions: RawTransaction[]) {
  const unique = new Map(transactions.filter((tx) => tx.id && !tx.deleted && !isInternalTransfer(tx)).map((tx) => [tx.id!, tx]));
  const active = [...unique.values()].sort((left, right) => (parseYclientsTime(left.date) ?? 0) - (parseYclientsTime(right.date) ?? 0)
    || Number(left.id) - Number(right.id));
  const money = new Map<string, number>();
  const key = (tx: RawTransaction) => `${txDay(tx)}:${tx.account?.id}`;
  for (const tx of active) {
    if (!tx.account?.id || kopeks(tx.amount) <= 0) continue;
    money.set(key(tx), (money.get(key(tx)) ?? 0) + kopeks(tx.amount));
  }
  const result = new Map<number, number>();
  for (const tx of active) {
    if (!tx.account?.id || kopeks(tx.amount) >= 0) continue;
    const left = (money.get(key(tx)) ?? 0) + kopeks(tx.amount);
    money.set(key(tx), left);
    result.set(tx.id!, left / 100);
  }
  return result;
}

const expenseVersion = (tx: RawTransaction) => createHash('sha256').update(JSON.stringify([
  tx.id, tx.last_change_date, tx.date, tx.amount, tx.account?.id, tx.expense?.id, tx.comment,
])).digest('hex');

export async function expensesView() {
  const today = vladivostokDate();
  const yesterday = shiftIsoDate(today, -1);
  const [choices, transactions, rights] = await Promise.all([expenseChoices(), getTransactions(yesterday, today, true), getYclientsRights()]);
  const balances = dailyCashAfterExpenses(transactions);
  const expenseRows = transactions.filter((tx) => !tx.deleted && Number(tx.amount) < 0
    && ARTICLE_NAMES.has(Number(tx.expense?.id)) && [yesterday, today].includes(txDay(tx)));
  return {
    ...choices,
    history: expenseRows.map((tx) => ({
      id: Number(tx.id), date: String(tx.date), article: ARTICLE_NAMES.get(Number(tx.expense?.id))!,
      amount: Number(tx.amount), account: tx.account?.title ?? '', comment: tx.comment ?? '',
      cashLeft: hasYclientsRight(rights, 'finances', 'finances_accounts_banalce_access') ? balances.get(Number(tx.id)) ?? null : null, version: expenseVersion(tx),
      deleteCandidate: hasYclientsRight(rights, 'finances', 'finances_delete_transactions_access') && !tx.record_id && !tx.visit_id && !tx.sold_item_id,
    })).sort((a, b) => (parseYclientsTime(b.date) ?? 0) - (parseYclientsTime(a.date) ?? 0) || b.id - a.id),
  };
}

export async function changeExpense(body: Record<string, unknown>, actor: string) {
  const today = vladivostokDate();
  const yesterday = shiftIsoDate(today, -1);
  if (body.action === 'addExpense') {
    const article = idOf(body.article);
    const account = idOf(body.account);
    const date = str(body.date, 10);
    if (![today, yesterday].includes(date)) throw new JournalError('Расход можно провести за сегодня или вчера.');
    const choices = await expenseChoices();
    if (!choices.articles.some((item) => item.id === article) || !choices.accounts.some((item) => item.id === account)) {
      throw new JournalError('Статья или касса недоступна.');
    }
    const when = localOperationTime(date, str(body.time, 5));
    const amount = -moneyOf(body.amount);
    const saved = await yclientsRequest<RawTransaction>(`/finance_transactions/${company}`, { method: 'POST', body: JSON.stringify({
      expense_id: article, account_id: account, amount, date: when, comment: str(body.comment, 1000),
    }) });
    if ((saved?.date && parseYclientsTime(saved.date) !== Date.parse(when.replace(' ', 'T') + YCLIENTS_OPERATION_OFFSET))
      || (saved?.amount != null && kopeks(saved.amount) !== kopeks(amount))
      || (saved?.account?.id && Number(saved.account.id) !== account)) {
      throw new JournalError('YCLIENTS вернул другие данные операции. Сверьте расход в кассе, не отправляйте его повторно.', 409);
    }
    return;
  }
  if (!hasYclientsRight(await getYclientsRights(), 'finances', 'finances_delete_transactions_access')) throw new JournalError('В YCLIENTS требуется право удаления платежей.', 403);
  const id = idOf(body.id);
  const transactions = await getTransactions(yesterday, today, true);
  const tx = transactions.find((item) => Number(item.id) === id);
  if (!tx || tx.deleted || ![today, yesterday].includes(txDay(tx)) || Number(tx.amount) >= 0 || !ARTICLE_NAMES.has(Number(tx.expense?.id))) {
    throw new JournalError('Расход за сегодня или вчера не найден.', 404);
  }
  if (expenseVersion(tx) !== body.version) throw new JournalError('Расход изменился. Обновите историю перед удалением.', 409);
  if (tx.record_id || tx.visit_id || tx.sold_item_id) throw new JournalError('Связанную операцию меняют из карточки визита или склада.', 409);
  if (tx.document_id) {
    const goods = await yclientsRequest<Array<{ document_id?: number }>>(
      `/storage_operations/documents/goods_transactions/${tx.document_id}`, undefined, { force: true });
    if (!Array.isArray(goods) || goods.length > 0) {
      throw new JournalError('Расход связан со складским документом. Откройте складскую операцию.', 409);
    }
  }
  await yclientsRequest(`/finance_transactions/${company}/${id}`, { method: 'DELETE' });
  if ((await getTransactions(yesterday, today, true)).some((item) => Number(item.id) === id && !item.deleted)) {
    throw new JournalError('Удаление пока не подтверждено YCLIENTS. Обновите историю.', 409);
  }
  await logAdminOperation({
    key: `expense:${id}:delete`, action: 'Удалён расход', entityId: id, actor,
    fields: { Статья: tx.expense?.title ?? '', Касса: tx.account?.title ?? '', Сумма: Number(tx.amount), Комментарий: tx.comment ?? '' },
  });
}
