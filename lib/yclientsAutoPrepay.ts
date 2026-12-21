import { bathDefinitions, YCLIENTS_COMPANY_ID as company } from './yclientsConfig.ts';
import { yclientsRequest } from './yclientsApi.ts';
import { JournalError, timing, validDay } from './yclientsJournal.ts';
import { localDate } from './workerRecords.ts';
import { assertVisitEditable, freshJournalRecord, updateVisit } from './yclientsJournalActions.ts';
import { checkoutState } from './yclientsPayments.ts';

export const AUTO_PREPAY_CASH = 'Предоплата перевод на карту';
export const AUTO_PREPAY_AMOUNTS = { small: 3000, 'big-1': 3500, 'big-2': 3500 } as const;
const CONFIRMED = 2;
const stepOne = (confirmed: 'done' | 'already') =>
  `Статус «Подтвердил» ${confirmed === 'done' ? 'установлен' : 'уже стоял'} (шаг 1 из 2).`;
const isCash = (title: unknown) => String(title ?? '').trim().toLowerCase() === AUTO_PREPAY_CASH.toLowerCase();
const statusOf = (record: { attendance?: unknown; visit_attendance?: unknown }) => Number(record.attendance ?? record.visit_attendance ?? 0);

export async function autoPrepay(id: number, role: string) {
  let record = await freshJournalRecord(id);
  const bath = bathDefinitions.find((item) => item.staffId === Number(record.staff_id));
  if (!bath || record.deleted) throw new JournalError('Автопредоплата доступна только для бань.', 409);
  assertVisitEditable(record);
  const times = timing(record);
  if (!times) throw new JournalError('Запись бани не найдена.', 404);
  validDay(localDate(times.start), role);
  const amount = AUTO_PREPAY_AMOUNTS[bath.id as keyof typeof AUTO_PREPAY_AMOUNTS];
  const payments = (record.finance_transactions ?? []).filter((tx) => !tx.deleted);
  const isPrepay = (tx: (typeof payments)[number]) => isCash(tx.account?.title) && Math.round(Number(tx.amount) * 100) === amount * 100;
  if (payments.some((tx) => !isPrepay(tx))) {
    throw new JournalError('У визита уже есть оплата. Автопредоплата не проводится — внесите предоплату вручную, если она нужна.', 409);
  }

  let confirmed: 'done' | 'already' = 'already';
  if (statusOf(record) !== CONFIRMED) {
    await updateVisit(record, { attendance: CONFIRMED });
    record = await freshJournalRecord(id);
    if (statusOf(record) !== CONFIRMED) throw new JournalError('Шаг 1 из 2 не подтверждён YCLIENTS. Обновите журнал и повторите.', 409);
    confirmed = 'done';
    const after = (record.finance_transactions ?? []).filter((tx) => !tx.deleted).length;
    if (after < payments.length) {
      throw new JournalError(`${stepOne(confirmed)} После смены статуса YCLIENTS не показывает прежнюю оплату визита. Предоплата не проведена — сверьте оплаты в YCLIENTS.`, 409);
    }
  }

  const paid = (record.finance_transactions ?? []).some((tx) => !tx.deleted && isPrepay(tx));
  if (paid) return { confirmed, payment: 'already' as const, amount };

  try {
    const state = await checkoutState(id, role);
    const cash = state.methods.find((item) => item.slug === 'account' && item.is_applicable && isCash(item.account?.title));
    const accountId = cash?.account_id ?? cash?.account?.id;
    if (!cash || !accountId) throw new JournalError(`Касса «${AUTO_PREPAY_CASH}» недоступна для визита.`, 409);
    if (Math.round(Number(cash.applicable_amount) * 100) < amount * 100) throw new JournalError(`Остаток к оплате меньше предоплаты ${amount} ₽.`, 409);
    const changed = await yclientsRequest<{ state?: unknown }>(`/company/${company}/sale/${state.documentId}/payment`, {
      method: 'POST', body: JSON.stringify({ payment: { method: { slug: 'account', account_id: accountId }, amount } }),
    });
    if (!changed?.state) throw new JournalError('YCLIENTS не подтвердил платёж. Сверьте оплаты визита перед повтором.', 409);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Не удалось провести предоплату.';
    const status = cause instanceof JournalError ? cause.status : 502;
    throw new JournalError(`${stepOne(confirmed)} Предоплата не проведена: ${message} При повторе статус не меняется, повторного платежа не будет.`, status);
  }
  return { confirmed, payment: 'done' as const, amount };
}
