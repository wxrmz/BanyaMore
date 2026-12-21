import { readJson, updateJson } from './jsonStore.ts';
import { shiftIsoDate } from './adminDateRange.ts';
import { vladivostokDate } from './vladivostokTime.ts';
import { bathDefinitions, CAFE, YCLIENTS_COMPANY_ID as company } from './yclientsConfig.ts';
import { setKitchenComment } from './kitchenComments.ts';
import { fetchPages, yclientsRequest, YclientsReportsError } from './yclientsApi.ts';
import { getCatalog, type RawRecord, type RawTransaction } from './yclientsReports.ts';
import { getYclientsRights, hasYclientsRight } from './yclientsRights.ts';
import { logAdminOperation } from './adminOperationHistory.ts';
import { expenseChoices } from './yclientsExpenses.ts';
import { JournalError, journalCard, journalVersion, timing, validDay } from './yclientsJournal.ts';
import { assertVisitEditable, freshJournalRecord, idOf, paymentsChanged, paymentsOf, plannedServices, statusOf, updateVisit, localOperationTime, moneyOf, str, YCLIENTS_OPERATION_OFFSET, yclientsOperationTime } from './yclientsJournalActions.ts';
import { localDate, parseYclientsTime } from './workerRecords.ts';

const FILE = 'stock-receipts.json';
const documentPath = (id: number) => `/storage_operations/documents/${company}/${id}`;
const goodsPath = (id: number) => `/storage_operations/documents/goods_transactions/${id}`;
const financePath = (id: number) => `/storage_operations/documents/finance_transactions/${id}`;
const cents = (value: unknown) => Math.round((Number(value) || 0) * 100);
const wallTime = (value: unknown) => {
  const ms = parseYclientsTime(value);
  return ms === null ? value : yclientsOperationTime(ms);
};
const eligibleDay = (date: string) => {
  const today = vladivostokDate();
  return date === today || date === shiftIsoDate(today, -1);
};

type Item = { goodId: number; title: string; quantity: number; price: number };
type Receipt = {
  key: string; date: string; datetime: string; storageId: number; accountId: number | null; staffId: number;
  comment: string; items: Item[]; actor: string; documentId?: number; number?: number;
  state: 'submitting' | 'pending' | 'confirmed' | 'deleted';
  removal?: { transaction?: number; lines: GoodTransaction[]; finance?: RawTransaction };

};
type Store = { records: Record<string, Receipt> };
type Document = { id?: number; number?: number; type_id?: number; storage_id?: number; comment?: string };
type GoodTransaction = { document_id?: number; type_id?: number; create_date?: string | number; id?: number; good_id?: number; amount?: number; cost?: number; cost_per_unit?: number; deleted?: boolean; storage_id?: number; good?: { title?: string } };
type RawStaff = { id: number; name: string; hidden?: boolean; fired?: boolean };
const getStore = () => readJson<Store>(FILE, { records: {} });
const update = <T,>(fn: (data: Store) => T) => updateJson<Store, T>(FILE, { records: {} }, fn);
const inProgress = new Set<string>();
const locked = async <T,>(key: string, job: () => Promise<T>) => {
  if (inProgress.has(key)) throw new JournalError('Этот приход уже обрабатывается.', 409);
  inProgress.add(key);
  try { return await job(); } finally { inProgress.delete(key); }
};
const getGoods = (id: number) => yclientsRequest<GoodTransaction[]>(goodsPath(id), undefined, { force: true });
const receiptDate = (value?: string | number) => typeof value === 'number'
  ? new Date(value * 1000).toISOString() : (value ?? '').replace(' ', 'T');
const getMoney = (id: number) => yclientsRequest<RawTransaction[]>(financePath(id), undefined, { force: true });
const postGoods = (body: unknown) => yclientsRequest<GoodTransaction>(`/storage_operations/goods_transactions/${company}`, { method: 'POST', body: JSON.stringify(body) });
const staffForReceipts = async () => {
  const excluded = new Set(bathDefinitions.filter((bath) => bath.id !== 'small').map((bath) => bath.staffId));
  const staff = await yclientsRequest<RawStaff[]>(`/staff/${company}`);
  return staff.filter((item) => !item.hidden && !item.fired && !excluded.has(Number(item.id)))
    .map((item) => ({ id: Number(item.id), title: item.name })).sort((a, b) => Number(b.title === 'Малая баня') - Number(a.title === 'Малая баня'));
};
const txBody = (item: Item) => ({ good_id: item.goodId, amount: item.quantity, cost_per_unit: item.price,
  discount: 0, cost: Math.round(item.quantity * cents(item.price)) / 100, operation_unit_type: 1 });

export function missingReceiptItems(items: Item[], transactions: GoodTransaction[]) {
  const active = transactions.filter((item) => !item.deleted);
  const matched = new Set<number>();
  const missing = items.filter((item) => {
    const existing = active.filter((transaction) => Number(transaction.good_id) === item.goodId);
    if (!existing.length) return true;
    if (existing.length !== 1 || Math.abs(Number(existing[0].amount)) !== item.quantity
      || cents(existing[0].cost_per_unit) !== cents(item.price)) {
      throw new JournalError('Состав прихода изменился в YCLIENTS. Сверьте документ перед продолжением.', 409);
    }
    matched.add(item.goodId);
    return false;
  });
  if (active.some((item) => !matched.has(Number(item.good_id)))) throw new JournalError('В документе есть дополнительные позиции. Сверьте приход.', 409);
  return missing;
}

export async function stockView() {
  const today = vladivostokDate();
  const yesterday = shiftIsoDate(today, -1);
  const remote = fetchPages<GoodTransaction>((page, count) => `/storages/transactions/${company}?${new URLSearchParams({
    page: String(page), count: String(count), start_date: yesterday, end_date: today,
  })}`, 100, { force: true }).catch(() => null);
  const [catalog, staff, cash, store, transactions] = await Promise.all([getCatalog(), staffForReceipts(), expenseChoices(), getStore(), remote]);
  const goods = catalog.goods.filter((item) => item.good_id && item.title).map((item) => ({
    id: Number(item.good_id), title: item.title!, price: Number(item.cost) || 0, unit: item.unit_short_title || 'шт.',
    amounts: (item.actual_amounts ?? []).map((value) => ({ storage: Number(value.storage_id), quantity: Number(value.amount) })),
    serial: Boolean(item.is_serial_number_required || item.type_id === 2 || item.type_id === 3),
  }));
  const storages = catalog.storages.filter((item) => item.id && item.title).map((item) => ({ id: Number(item.id), title: item.title! }));
  const recent = Object.values(store.records).filter((item) => item.state !== 'deleted' && eligibleDay(item.date)).slice(-50).reverse();
  const rowsFor = (rows: GoodTransaction[], storageId: number) => rows.filter((row) => !row.deleted).map((row) => {
    const good = goods.find((entry) => entry.id === Number(row.good_id));
    return { id: Number(row.id), title: good?.title ?? row.good?.title, quantity: Math.abs(Number(row.amount)),
      stock: good?.amounts.find((balance) => balance.storage === storageId)?.quantity ?? null, unit: good?.unit ?? 'шт.' };
  });
  const history = await Promise.all(recent.map(async (item) => {
    const rows = item.documentId ? await getGoods(item.documentId).catch(() => null) : null;
    return {
      key: item.key, documentId: item.documentId, number: item.number, date: item.datetime.replace(' ', 'T') + YCLIENTS_OPERATION_OFFSET, state: item.state, paid: item.accountId !== null, editable: true,
      removal: item.removal ? { transaction: item.removal.transaction ?? null } : null,
      storage: storages.find((storage) => storage.id === item.storageId)?.title ?? String(item.storageId),
      rows: rowsFor(rows ?? [], item.storageId),
    };
  }));
  const localIds = new Set(Object.values(store.records).map((receipt) => receipt.documentId));
  const imported = new Map<number, GoodTransaction[]>();
  for (const item of transactions ?? []) {
    const id = Number(item.document_id);
    if (!id || localIds.has(id) || Number(item.type_id) !== 3 || item.deleted) continue;
    const ms = typeof item.create_date === 'number' ? item.create_date * 1000 : parseYclientsTime(item.create_date);
    if (ms === null || !eligibleDay(vladivostokDate(new Date(ms)))) continue;
    const group = imported.get(id) ?? [];
    group.push(item);
    imported.set(id, group);
  }
  for (const [id, rows] of imported) {
    const item = rows[0];
    const storageId = Number(item.storage_id);
    history.push({ key: `yclients-${id}`, documentId: id, number: undefined, date: receiptDate(item.create_date), state: 'confirmed',
      paid: false, editable: false, removal: null, storage: storages.find((storage) => storage.id === storageId)?.title ?? String(storageId), rows: rowsFor(rows, storageId) });
  }
  history.sort((a, b) => b.date.localeCompare(a.date));
  return { goods, storages, staff, accounts: cash.accounts, history, warnings: [...catalog.issues, ...(transactions === null ? [{ id: 'stock:history', source: 'История складских операций', message: 'YCLIENTS не вернул список приходов.' }] : [])] };
}

export const saleStock = async () => {
  const catalog = await getCatalog();
  return {
    goods: catalog.goods.filter((item) => item.good_id && item.title).map((item) => ({
      id: Number(item.good_id), title: item.title!, price: Number(item.cost) || 0,
      serial: Boolean(item.is_serial_number_required || item.type_id === 2 || item.type_id === 3),
      amounts: item.actual_amounts ?? [],
    })),
    storages: catalog.storages.filter((item) => item.for_sale !== false && item.for_sale !== 0),
  };
};

export async function changeVisitGoods(body: Record<string, unknown>, identity: { role: string; login: string }) {
  if (body.action !== 'deleteGood') {
    return saveVisit({ id: body.id, version: body.version, goods: [{ goodId: body.goodId, storage: body.storage, quantity: body.quantity, serial: body.serial }] }, identity);
  }
  const recordId = idOf(body.id);
  const record = await freshJournalRecord(recordId);
  const card = journalCard(record, []);
  const times = timing(record);
  if (!card || !times) throw new JournalError('Визит недоступен для изменения состава.', 409);
  assertVisitEditable(record);
  validDay(localDate(times.start), identity.role);
  if (journalVersion(record) !== body.version) throw new JournalError('Визит изменился. Обновите журнал.', 409);
  const document = record.documents?.find((item) => Number(item.type_id) === 7);
  if (!document?.id) throw new JournalError('В YCLIENTS нет документа визита.', 409);
  const rights = await getYclientsRights();
  {
    const id = idOf(body.transaction);
    const item = record.goods_transactions?.find((row) => !row.deleted && Number(row.id) === id);
    if (!item || !hasYclientsRight(rights, 'record_form', 'records_goods_edit_transaction_access')) {
      throw new JournalError('Позиция недоступна или требуется право изменения продаж товаров.', 403);
    }
    const row = card.goods.find((good) => good.id === id);
    if (!row || record.finance_transactions === undefined || (record.paid_full && !card.payments.length) || cents(card.total - row.total - card.paid) < 0) {
      throw new JournalError('Сумма визита станет меньше оплаченной или YCLIENTS не вернул оплаты.', 409);
    }
    await yclientsRequest(`/storage_operations/goods_transactions/${company}/${id}`, { method: 'DELETE' });
    if ((await freshJournalRecord(recordId)).goods_transactions?.some((value) => !value.deleted && Number(value.id) === id)) {
      throw new JournalError('YCLIENTS пока не подтвердил удаление товара.', 409);
    }
    await logAdminOperation({ key: `visit-good:${id}:delete`, entityId: Number(record.visit_id) || recordId,
      action: 'Удалён товар из визита', actor: identity.login, fields: { Баня: card.bath, Позиция: row.title, Количество: row.quantity, Сумма: row.total } });
    return;
  }
}

type GoodRow = { good_id: number; title: string; amount: number; cost_per_unit: number; price: number; cost: number; discount: 0;
  operation_unit_type: 1; master_id?: number; storage_id: number; good_special_number?: string };

async function goodRows(record: RawRecord, inputs: unknown[]): Promise<GoodRow[]> {
  if (!inputs.length) return [];
  if (!record.documents?.some((item) => Number(item.type_id) === 7 && item.id)) throw new JournalError('В YCLIENTS нет документа визита.', 409);
  if (!hasYclientsRight(await getYclientsRights(), 'record_form', 'records_goods_create_transaction_access')) {
    throw new JournalError('Требуется право продажи товаров в записи.', 403);
  }
  const stock = await saleStock();
  return inputs.map((raw) => {
    const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const goodId = idOf(input.goodId);
    const storageId = idOf(input.storage);
    const quantity = idOf(input.quantity);
    const item = stock.goods.find((good) => good.id === goodId);
    const storage = stock.storages.find((row) => Number(row.id) === storageId);
    if (!item || !storage || quantity > 1000) throw new JournalError('Проверьте товар, склад и количество.');
    const serial = str(input.serial, 120);
    if (item.serial && (quantity !== 1 || !serial)) throw new JournalError(`Для «${item.title}» укажите серийный номер и количество 1.`);
    return { good_id: goodId, title: item.title, amount: -quantity, cost_per_unit: item.price, price: item.price,
      cost: Math.round(quantity * cents(item.price)) / 100, discount: 0, operation_unit_type: 1,
      master_id: record.staff_id, storage_id: storageId, ...(serial ? { good_special_number: serial } : {}) };
  });
}

const MAX_CART_ITEMS = 30;

export async function saveVisit(body: Record<string, unknown>, identity: { role: string; login: string }) {
  const services = Array.isArray(body.services) ? body.services : [];
  const goods = Array.isArray(body.goods) ? body.goods : [];
  if (!services.length && !goods.length) throw new JournalError('Выберите позиции для записи.');
  if (services.length + goods.length > MAX_CART_ITEMS) throw new JournalError(`Не больше ${MAX_CART_ITEMS} позиций за одно сохранение.`);
  const recordId = idOf(body.id);
  const record = await freshJournalRecord(recordId);
  const times = timing(record);
  const bath = [...bathDefinitions, CAFE].find((item) => item.staffId === Number(record.staff_id));
  if (!times || !bath || record.deleted) throw new JournalError('Запись бани не найдена.', 404);
  assertVisitEditable(record);
  validDay(localDate(times.start), identity.role);
  if (journalVersion(record) !== body.version) throw new JournalError('Запись изменилась. Обновите журнал и повторите действие.', 409);
  const plan = await plannedServices(record, bath.staffId, services);
  const rows = await goodRows(record, goods);
  const before = new Set((record.goods_transactions ?? []).map((row) => Number(row.id)));
  await updateVisit(record, { services: plan.next, goods: rows });
  const saved = await freshJournalRecord(recordId);
  const savedServices = (saved.services ?? []).filter((item) => !item.deleted);
  const fresh = (saved.goods_transactions ?? []).filter((row) => !row.deleted && !before.has(Number(row.id)));
  const goodsSaved = rows.every((row) => {
    const index = fresh.findIndex((value) => Number(value.good_id) === row.good_id && Number(value.storage_id) === row.storage_id
      && Math.abs(Number(value.amount)) === -row.amount);
    return index >= 0 && fresh.splice(index, 1).length === 1;
  });
  const servicesSaved = [...plan.expected].every(([id, amount]) => Number(savedServices.find((item) => Number(item.id) === id)?.amount ?? 0) === amount);
  if (!goodsSaved || !servicesSaved) throw new JournalError('YCLIENTS не подтвердил состав визита. Обновите визит и сверьте позиции перед повтором.', 409);
  if (statusOf(saved) !== statusOf(record)) throw new JournalError('Позиции сохранены, но в YCLIENTS сменился статус записи. Откройте запись в YCLIENTS и верните статус.', 409);
  if (paymentsOf(saved) !== paymentsOf(record)) throw new JournalError(paymentsChanged, 409);
  if (plan.kitchen && typeof body.kitchenComment === 'string') await setKitchenComment(recordId, str(body.kitchenComment, 300));
}

export async function createReceipt(body: Record<string, unknown>, actor: string) {
  const key = str(body.requestId, 36);
  if (!/^[\da-f-]{36}$/i.test(key)) throw new JournalError('Обновите форму прихода.');
  return locked(key, async () => {
    let entry: Receipt | undefined = (await getStore()).records[key];
    if (entry?.state === 'confirmed') return;
    if (entry?.state === 'deleted') throw new JournalError('Приход уже удалён. Создайте новый.', 409);
    if (entry && entry.actor !== actor) throw new JournalError('Приход создан другим сотрудником.', 403);
    if (entry && !entry.documentId) throw new JournalError('Номер документа не подтверждён. Найдите приход в YCLIENTS перед повторной отправкой.', 409);
    if (!entry) {
      const date = str(body.date, 10);
      if (!eligibleDay(date)) throw new JournalError('Приход можно провести за вчера или сегодня.');
      const datetime = localOperationTime(date, str(body.time, 5));
      const storageId = idOf(body.storage);
      const staffId = idOf(body.staff);
      const accountId = body.paid === true ? idOf(body.account) : null;
      const [reference, rights] = await Promise.all([stockView(), getYclientsRights()]);
      if (!hasYclientsRight(rights, 'storages', 'storages_create_transactions_buy_access')) {
        throw new JournalError('В YCLIENTS требуется право оформления прихода.', 403);
      }
      if (!reference.storages.some((item) => item.id === storageId) || !reference.staff.some((item) => item.id === staffId)
        || (accountId !== null && !reference.accounts.some((item) => item.id === accountId))) throw new JournalError('Недопустимый склад, сотрудник или касса.');
      if (!Array.isArray(body.items) || !body.items.length || body.items.length > 40) throw new JournalError('Добавьте от одной до 40 позиций.');
      const items = body.items.map((value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new JournalError('Некорректная позиция прихода.');
        const data = value as Record<string, unknown>;
        const goodId = idOf(data.id);
        const quantity = Number(data.quantity);
        if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100_000) throw new JournalError('Укажите положительное количество.');
        const good = reference.goods.find((item) => item.id === goodId);
        if (!good) throw new JournalError('Товар отсутствует в каталоге.');
        const price = (data.price === '' || data.price === 0 || data.price === '0') && accountId === null ? 0 : moneyOf(data.price);
        return { goodId, title: good.title, quantity, price };
      });
      if (new Set(items.map((item) => item.goodId)).size !== items.length) throw new JournalError('Объедините одинаковые товары в одну строку.');
      entry = { key, date, datetime, storageId, staffId, accountId, items, actor, comment: str(body.comment, 600), state: 'submitting' };
      const draft = entry;
      await update((store) => { store.records[key] = draft; });
      const result = await yclientsRequest<{ document?: Document }>(`/storage_operations/operation/${company}`, {
        method: 'POST', body: JSON.stringify({
          type_id: 3, storage_id: storageId, master_id: staffId, create_date: datetime,
          comment: [draft.comment, `BanyaMore ${key}`].filter(Boolean).join(' · '),
          goods_transactions: items.map(txBody),
          ...(accountId !== null ? { is_paid: true, account_id: accountId } : {}),
        }),
      }).catch(async (error: unknown) => {
        if (error instanceof YclientsReportsError && error.status >= 400 && error.status <= 422) {
          await update((store) => { delete store.records[key]; });
        }
        throw error;
      });
      if (!result?.document?.id) throw new JournalError('YCLIENTS не подтвердил номер прихода. Найдите документ перед повторной отправкой.', 409);
      entry = { ...draft, documentId: Number(result.document.id), number: Number(result.document.number) || undefined, state: 'pending' };
      const submitted = entry;
      await update((store) => { store.records[key] = submitted; });
    }
    const documentId = idOf(entry.documentId);
    const checked = await yclientsRequest<Document>(documentPath(documentId), undefined, { force: true });
    if (Number(checked.type_id) !== 3 || Number(checked.storage_id) !== entry.storageId) {
      throw new JournalError('YCLIENTS вернул другой складской документ.', 409);
    }
    const firstCheck = await getGoods(documentId);
    for (const item of missingReceiptItems(entry.items, firstCheck)) {
      await postGoods({ ...txBody(item), document_id: documentId, master_id: entry.staffId });
    }
    if (missingReceiptItems(entry.items, await getGoods(documentId)).length) throw new JournalError('YCLIENTS подтвердил только часть позиций. Повторите сверку того же прихода.', 409);
    if (entry.accountId !== null) {
      const linked = (await getMoney(documentId)).filter((tx) => !tx.deleted);
      const total = entry.items.reduce((sum, item) => sum + Math.round(cents(item.price) * item.quantity), 0);
      if (linked.length !== 1 || Number(linked[0].account?.id) !== entry.accountId || cents(linked[0].amount) !== -total) {
        throw new JournalError('Товары подтверждены. Связанное списание не подтверждено YCLIENTS. Не создавайте второй приход.', 409);
      }
    }
    await logAdminOperation({ key: `receipt:${documentId}:create`, action: 'Оформлен приход', entityId: documentId, actor,
      fields: { Склад: entry.storageId, Документ: entry.number ?? documentId,
        Позиции: entry.items.map((item) => `${item.title} × ${item.quantity}`).join(', '),
        Списание: entry.accountId === null ? 'Без оплаты' : entry.items.reduce((sum, item) => sum + item.price * item.quantity, 0) },
    });
    await update((store) => { store.records[key].state = 'confirmed'; });
  });
}

export async function deleteReceipt(body: Record<string, unknown>, actor: string) {
  const key = str(body.requestId, 36);
  return locked(key, async () => {
    const entry = (await getStore()).records[key];
    if (!entry?.documentId || !eligibleDay(entry.date)) throw new JournalError('Доступны только приходы, созданные здесь за вчера или сегодня.', 404);
    if (entry.state === 'deleted') return;
    const documentId = entry.documentId;
    const everything = body.action === 'deleteReceipt';
    const lineId = everything ? undefined : idOf(body.transaction);
    let removal = entry.removal;
    if (removal && removal.transaction !== lineId) throw new JournalError('Сначала завершите предыдущую операцию удаления.', 409);
    const listGoods = () => getGoods(documentId).catch((error: unknown) => {
      if (everything && error instanceof YclientsReportsError && error.status === 404) return [];
      throw error;
    });
    const active = (rows: GoodTransaction[]) => rows.filter((item) => !item.deleted);
    const before = active(await listGoods());
    if (!removal) {
      if (entry.state !== 'confirmed') throw new JournalError('Сначала подтвердите приход.', 409);
      const checked = await yclientsRequest<Document>(documentPath(documentId), undefined, { force: true });
      if (Number(checked.type_id) !== 3 || Number(checked.storage_id) !== entry.storageId) throw new JournalError('Документ изменился в YCLIENTS.', 409);
      const lines = everything ? before : before.filter((item) => Number(item.id) === lineId);
      if (!everything && !lines.length) throw new JournalError('Позиция уже удалена. Обновите историю прихода.', 409);
      const finance = entry.accountId === null ? [] : (await getMoney(documentId)).filter((tx) => !tx.deleted);
      if (entry.accountId !== null && (finance.length !== 1 || Number(finance[0].account?.id) !== entry.accountId)) {
        throw new JournalError('У оплаченного прихода не получилось подтвердить связанное списание.', 409);
      }
      removal = { transaction: lineId, lines, finance: finance[0] };
      await update((store) => { store.records[key].removal = removal; });
    }

    if (everything) {
      const found = await yclientsRequest<Document>(documentPath(documentId), undefined, { force: true }).catch((error: unknown) => {
        if (error instanceof YclientsReportsError && error.status === 404) return null;
        throw error;
      });
      if (found) await yclientsRequest(documentPath(documentId), { method: 'DELETE' });
    } else if (before.some((item) => Number(item.id) === lineId)) {
      await yclientsRequest(`/storage_operations/goods_transactions/${company}/${lineId}`, { method: 'DELETE' });
    }
    const remaining = active(await listGoods());
    if (remaining.some((item) => everything || Number(item.id) === lineId)) throw new JournalError('YCLIENTS не подтвердил удаление позиции.', 409);

    const nextTotal = remaining.reduce((sum, item) => sum + cents(item.cost), 0);
    const tx = removal.finance;
    if (tx?.id) {
      const path = `/finance_transactions/${company}/${tx.id}`;
      const readPayment = () => yclientsRequest<RawTransaction>(path, undefined, { force: true }).catch((error: unknown) => {
        if (error instanceof YclientsReportsError && error.status === 404) return null;
        throw error;
      });
      const linked = await readPayment();
      if (linked && !linked.deleted && !nextTotal) await yclientsRequest(path, { method: 'DELETE' });
      else if (linked && !linked.deleted && cents(linked.amount) !== -nextTotal) {
        await yclientsRequest(path, { method: 'PUT', body: JSON.stringify({
          expense_id: tx.expense?.id, account_id: entry.accountId, amount: -nextTotal / 100, date: wallTime(tx.date), comment: tx.comment ?? '',
        }) });
      }
      const verified = await readPayment();
      if (nextTotal ? !verified || verified.deleted || cents(verified.amount) !== -nextTotal
        : verified && !verified.deleted) {
        throw new JournalError('Товар удалён. После сверки списания завершите ту же операцию.', 409);
      }
    }
    await logAdminOperation({ key: `receipt:${documentId}:${lineId ?? 'all'}:delete`, action: everything ? 'Удалён приход' : 'Удалена позиция прихода', entityId: documentId, actor,
      fields: { Склад: entry.storageId, Документ: entry.number ?? documentId,
        Позиции: removal.lines.map((item) => `${item.good?.title ?? entry.items.find((good) => good.goodId === Number(item.good_id))?.title ?? item.good_id} × ${Math.abs(Number(item.amount))}`).join(', '),
        Списание: tx ? `${tx.amount} → ${-nextTotal / 100}` : 'Без оплаты' },
    });
    const removedIds = new Set(removal.lines.map((row) => Number(row.good_id)));
    await update((store) => {
      const receipt = store.records[key];
      if (everything) receipt.state = 'deleted';
      else receipt.items = receipt.items.filter((item) => !removedIds.has(item.goodId));
      delete receipt.removal;
    });
  });
}
