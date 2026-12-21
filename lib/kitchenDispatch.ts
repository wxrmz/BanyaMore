import { readJson, updateJson } from './jsonStore.ts';
import { kitchenItemsOf, safeComment, type KitchenItem } from './kitchen.ts';
import { clock, localDate, parseYclientsTime, recordStartMs, workerBaths, type LiveRecord } from './workerRecords.ts';
import { notifyWorkers } from './workerPush.ts';
import { JournalError } from './yclientsJournal.ts';
import type { StaffMember } from './adminAccounts.ts';
import type { PushPayload } from './push.ts';

const FILE = 'kitchen-dispatch.json';
const KEEP_MS = 30 * 24 * 60 * 60_000;

export type DispatchStatus = 'sent' | 'accepted' | 'done';
export type KitchenDispatch = {
  recordId: number; bathTitle: string; date: string; readyAt: number; items: KitchenItem[]; comment?: string;
  signature: string; sentAt: number; delivered?: boolean; sentBy: string; status: DispatchStatus; acceptedBy?: string; doneBy?: string;
};
type Store = Record<string, KitchenDispatch>;
type Notify = typeof notifyWorkers;

export const DISPATCH_LABELS: Record<DispatchStatus, string> = { sent: 'Отправлен', accepted: 'Принят', done: 'Завершён' };
const signatureOf = (items: KitchenItem[], comment: string, readyAt: number) =>
  JSON.stringify([readyAt, comment, items.map((item) => [item.key, item.qty])]);
const itemLine = (item: KitchenItem) => `${item.name}${item.weight ? ` (${item.weight})` : ''} — ${item.qty} шт.`;
const dayMonth = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}`;

export const kitchenOrderUrl = (order: Pick<KitchenDispatch, 'recordId' | 'date'>) => `/worker?tab=kitchen&order=${order.recordId}&date=${order.date}`;

export const adminKitchenOrderUrl = (order: { recordId: number; date: string }) => `/admin/kitchen?order=${order.recordId}&date=${order.date}`;

export const adminKeys = (staff: StaffMember[]) => staff.filter((member) => member.role === 'admin').map((member) => member.key);

export const kitchenProblemNotice = (order: { recordId: number; bathTitle: string; date: string }): PushPayload => ({
  title: `Проблема с заказом №${order.recordId}`,
  body: `${order.bathTitle}. Откройте карточку заказа.`,
  url: adminKitchenOrderUrl(order),
  tag: `kitchen-issue-${order.recordId}`,
});

export function kitchenSendNotice(order: KitchenDispatch) {
  return {
    title: `ЗАКАЗ КУХНИ — ${order.bathTitle.toLocaleUpperCase('ru-RU')}`,
    body: [`Дата: ${dayMonth(order.date)}`, `Готовность: ${clock(order.readyAt)}`, ...order.items.map(itemLine),
      ...(order.comment ? [`Комментарий: ${order.comment}`] : [])].join('\n'),
    url: kitchenOrderUrl(order),
    tag: `kitchen-order-${order.recordId}`,
  };
}

export async function sendKitchenOrder(record: LiveRecord, who: string, now = Date.now(), notify: Notify = notifyWorkers) {
  const recordId = Number(record.id);
  const readyAt = recordStartMs(record);
  const items = kitchenItemsOf(record);
  if (!recordId || readyAt === null) throw new JournalError('Запись не найдена.', 404);
  if (!items.length) throw new JournalError('В записи нет позиций кухни.', 409);
  const comment = safeComment(record.kitchen_comment);
  const signature = signatureOf(items, comment, readyAt);
  const bathTitle = workerBaths().find((bath) => bath.staffId === Number(record.staff_id))?.title ?? 'Баня';
  const outcome = await updateJson<Store, { state: 'sent' | 'already'; order: KitchenDispatch }>(FILE, {}, (store) => {
    for (const [key, value] of Object.entries(store)) if (value.readyAt < now - KEEP_MS) delete store[key];
    const previous = store[String(recordId)];
    if (previous?.signature === signature && previous.delivered !== false) return { state: 'already', order: previous };
    const order: KitchenDispatch = { recordId, bathTitle, date: localDate(readyAt), readyAt, items,
      ...(comment ? { comment } : {}), signature, sentAt: now, sentBy: who.slice(0, 80), status: 'sent' };
    store[String(recordId)] = order;
    return { state: 'sent', order };
  });
  if (outcome.state === 'already') return { ...outcome, delivered: true };
  const result = await notify('kitchen', kitchenSendNotice(outcome.order), `kitchen-send:${recordId}:${outcome.order.sentAt}`,
    { urgency: 'high', ttlSeconds: 6 * 60 * 60, source: 'manual' });
  const delivered = result.sent > 0;
  if (!delivered) {
    await updateJson<Store>(FILE, {}, (store) => {
      const current = store[String(recordId)];
      if (current?.sentAt === outcome.order.sentAt) current.delivered = false;
    });
  }
  return { ...outcome, delivered };
}

export const readDispatches = () => readJson<Store>(FILE, {});
export const kitchenDispatchOf = async (recordId: number) => (await readJson<Store>(FILE, {}))[String(recordId)] ?? null;
export const dispatchedRecordIds = async () => new Set(Object.keys(await readJson<Store>(FILE, {})).map(Number));

export async function listDispatches(date: string) {
  return Object.values(await readJson<Store>(FILE, {})).filter((order) => order.date === date).sort((a, b) => a.readyAt - b.readyAt);
}

export function liveDispatches(orders: KitchenDispatch[], records: Array<{ id?: number; datetime?: string; deleted?: unknown; attendance?: number; visit_attendance?: number }>) {
  const byId = new Map(records.map((record) => [Number(record.id), record]));
  return orders.flatMap((order) => {
    const record = byId.get(order.recordId);
    if (!record || record.deleted || Number(record.attendance ?? record.visit_attendance) === -1) return [];
    const start = parseYclientsTime(record.datetime);
    return start !== null && localDate(start) === order.date ? [{ ...order, readyAt: start }] : [];
  }).sort((a, b) => a.readyAt - b.readyAt);
}

export async function setDispatchStatus(recordId: number, action: 'accept' | 'complete', who: string) {
  return updateJson<Store, KitchenDispatch | null>(FILE, {}, (store) => {
    const order = store[String(recordId)];
    if (!order) return null;
    if (action === 'accept' && order.status === 'sent') Object.assign(order, { status: 'accepted', acceptedBy: who.slice(0, 80) });
    if (action === 'complete' && order.status !== 'done') Object.assign(order, { status: 'done', doneBy: who.slice(0, 80) });
    return order;
  });
}

export const shouldPushKitchenEvent = (event: { kind: string; recordId: number; silent: boolean }, sent: Set<number>) =>
  !event.silent && (event.kind === 'cancelled' || event.kind === 'moved') && sent.has(event.recordId);
