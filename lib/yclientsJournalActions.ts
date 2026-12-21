import { CAFE, DEFAULT_BATHS, bathDefinitions, YCLIENTS_COMPANY_ID as company } from './yclientsConfig.ts';
import { currentKitchenServiceIds, getCatalog, type RawRecord, type RawRecordService } from './yclientsReports.ts';
import { yclientsRequest, YclientsReportsError } from './yclientsApi.ts';
import { CLEANING_SECONDS, equivalentRental, extensionOptions, extensionPrice, isPriceRange, JournalError, journalCard, journalVersion, overlapsBooking, scheduleRecords, serviceKind, timing, validDay } from './yclientsJournal.ts';
import { localDate } from './workerRecords.ts';
import { getYclientsRights, hasYclientsRight } from './yclientsRights.ts';
import { setKitchenComment } from './kitchenComments.ts';
import { logAdminOperation } from './adminOperationHistory.ts';

export const str = (value: unknown, length: number) => typeof value === 'string' ? value.trim().slice(0, length) : '';
export const idOf = (value: unknown) => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new JournalError('Некорректный идентификатор.');
  return id;
};
export const moneyOf = (value: unknown) => {
  if (typeof value !== 'string' && typeof value !== 'number') throw new JournalError('Введите сумму.');
  const text = String(value).trim().replace(',', '.');
  const money = Number(text);
  if (!/^\d+(\.\d{1,2})?$/.test(text) || money <= 0 || money > 10_000_000) throw new JournalError('Введите положительную сумму с точностью до копеек.');
  return money;
};

export function localStart(date: string, time: string, role: string) {
  validDay(date, role);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new JournalError('Введите время начала.');
  return `${date}T${time}:00+10:00`;
}

export const YCLIENTS_OPERATION_OFFSET = '+04:00';
export const yclientsOperationTime = (ms: number) =>
  new Date(ms + 4 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
export const localOperationTime = (date: string, time: string) =>
  yclientsOperationTime(Date.parse(localStart(date, time, 'admin')));

const recordPath = (id: number) => `/record/${company}/${id}`;
export const freshJournalRecord = (id: number) =>
  yclientsRequest<RawRecord>(`${recordPath(id)}?include_finance_transactions=1`, undefined, { force: true });
const noReminders = { send_sms: false, sms_before: false, sms_remain_hours: 0, email_remain_hours: 0 };
const noOverlap = (records: RawRecord[], staffId: number, start: number, seconds: number, except?: number) => {
  if (overlapsBooking(records, staffId, start, start + seconds * 1000, except)) {
    throw new JournalError('Запись пересекается с другой бронью или уборкой.', 409);
  }
};

const changedMessage = 'YCLIENTS не подтвердил итог операции. Обновите журнал и сверьте запись перед повтором.';
const updateRecord = (id: number, body: Record<string, unknown>) => yclientsRequest<RawRecord>(
  recordPath(id), { method: 'PUT', body: JSON.stringify(body) });
const live = <T extends { deleted?: boolean }>(rows?: T[]) => (rows ?? []).filter((row) => !row.deleted);
const recordBody = (record: RawRecord, change: Record<string, unknown>) => {
  const times = timing(record);
  if (!times) throw new JournalError('Запись бани не найдена.', 404);
  const services = live(record.services);
  const client = record.client;
  return {
    staff_id: Number(record.staff_id), datetime: new Date(times.start + 10 * 3_600_000).toISOString().slice(0, 19).replace('T', ' '),
    seance_length: (times.cleanUntil - times.start) / 1000, technical_break_duration: (times.cleanUntil - times.end) / 1000,
    services: serviceBody(services, services),
    ...(client?.phone ? { client: { id: client.id, name: client.name, phone: client.phone, email: client.email } } : {}),
    attendance: statusOf(record), save_if_busy: false, ...noReminders, ...change,
  };
};
export async function updateVisit(record: RawRecord, change: { attendance?: number; goods?: Record<string, unknown>[]; services?: RawRecordService[] }) {
  const visitId = Number(record.visit_id);
  if (!visitId) throw new JournalError('В YCLIENTS нет визита для этой записи.', 409);
  await yclientsRequest(`/visits/${visitId}/${record.id}`, { method: 'PUT', body: JSON.stringify({
    attendance: change.attendance ?? Number(record.attendance ?? record.visit_attendance ?? 0),
    comment: record.comment ?? '',
    services: (change.services ?? live(record.services)).map((item) => ({ ...item, record_id: record.id })),
    goods_transactions: [...live(record.goods_transactions), ...(change.goods ?? [])],
    new_transactions: [], deleted_transaction_ids: [],
  }) });
}
export function assertVisitEditable(record: RawRecord) {
  const status = Number(record.attendance ?? record.visit_attendance ?? 0);
  if (status === 1) throw new JournalError('Гость пришёл: визит открыт только для просмотра.', 409);
  if (status === -1) throw new JournalError('Для записи со статусом «Не пришёл» визит закрыт для изменений.', 409);
}
export function assertStatusChangeAllowed(record: RawRecord) {
  if (Number(record.attendance ?? record.visit_attendance ?? 0) === 1) throw new JournalError('Гость пришёл: статус больше не меняется.', 409);
}
export const paymentsOf =(r: RawRecord) => JSON.stringify(live(r.finance_transactions).map((x) => [x.id, x.amount]).sort());
const contents = (r: RawRecord) => JSON.stringify([r.client?.id,
  live(r.services).map((x) => [Number(x.id), Number(x.amount ?? 1), Number(x.cost_to_pay ?? x.cost ?? 0)]).sort(),
  live(r.goods_transactions).map((x) => [x.id, x.amount]).sort(), paymentsOf(r)]);
export const paymentsChanged = 'Изменение сохранено, но оплаты визита в YCLIENTS изменились. Откройте визит в YCLIENTS и сверьте оплаты.';
const serviceBody = (next: RawRecordService[], previous: RawRecordService[]) => next.map((item) => ({
  id: item.id, amount: item.amount ?? 1,
  first_cost: item.first_cost ?? item.cost_per_unit ?? item.manual_cost,
  manual_cost: item.manual_cost ?? item.cost_per_unit,
  discount: item.discount,
  ...(item.cost !== undefined ? { cost: item.cost * (Number(item.amount ?? 1) / Number(previous.find((service) => service.id === item.id)?.amount ?? item.amount ?? 1)) } : {}),
}));
const EXTENSION_SERVICES = { 30: 20897517, 60: 20898666 } as const;
export const statusOf = (item: RawRecord) => Number(item.attendance ?? item.visit_attendance ?? 0);
const assertStatusKept = (saved: RawRecord, record: RawRecord, done: string) => {
  if (statusOf(saved) === statusOf(record)) return;
  const was = ({ 0: 'Ожидание', 1: 'Пришёл', 2: 'Подтвердил' } as Record<number, string>)[statusOf(record)] ?? 'прежний';
  throw new JournalError(`${done}, но в YCLIENTS сменился статус записи. Откройте запись в YCLIENTS и верните статус «${was}».`, 409);
};
const refundFirst = 'С новым тарифом сумма станет меньше уже оплаченной. Сначала оформите возврат.';
type LoyaltyRow = { status_id?: number; is_discount?: boolean; is_loyalty_withdraw?: boolean };
async function assertNoDiscount(record: RawRecord, rental: RawRecordService, then: string) {
  const refuse = () => new JournalError(`Сначала отмените акцию или скидку на аренду, затем ${then}.`, 409);
  if (Number(rental.discount) || 0) throw refuse();
  const visitId = Number(record.visit_id);
  if (!visitId) return;
  const rows = await yclientsRequest<LoyaltyRow[]>(`/visit/loyalty/transactions/${visitId}`, undefined, { force: true });
  if (rows.some((row) => Number(row.status_id ?? 1) === 1 && row.is_discount !== false && !row.is_loyalty_withdraw)) throw refuse();
}
async function rentalSwap(record: RawRecord, target: { staffId: number; title: string }) {
  const services = live(record.services);
  const rental = services.find((item) => serviceKind(Number(item.id)) === 'rental');
  if (rental) await assertNoDiscount(record, rental, 'перенесите запись');
  const tariff = rental ? equivalentRental(Number(rental.id), target.staffId) : null;
  const service = tariff && (await getCatalog()).services.find((item) => Number(item.id) === tariff.serviceId);
  const price = Number(service?.price_min);
  const label = rental?.title?.trim() || DEFAULT_BATHS.flatMap((bath) => bath.bookingServices)
    .find((item) => item.serviceId === Number(rental?.id))?.label || 'Аренда';
  if (!rental || !tariff || !(price > 0) || isPriceRange(service, price)) {
    throw new JournalError(`В бане «${target.title}» нет аналогичной услуги «${label}». Запись не изменена.`, 409);
  }
  if (record.finance_transactions === undefined) throw new JournalError('YCLIENTS не вернул оплаты визита. Сверьте баланс в YCLIENTS.', 409);
  const card = journalCard(record, [])!;
  if (Math.round((card.total - (Number(rental.cost_to_pay ?? rental.cost) || 0) + price - card.paid) * 100) < 0) throw new JournalError(refundFirst, 409);
  const next = services.map((item) => item === rental
    ? { id: tariff.serviceId, amount: 1, cost_per_unit: price, first_cost: price, manual_cost: price, cost: price, discount: 0 } : item);
  return { from: Number(rental.id), to: tariff.serviceId, services: serviceBody(next, services) };
}
async function autoExtend(record: RawRecord, minutes: number, day: string, expectedPrice: unknown) {
  const recordId = Number(record.id);
  const times = timing(record);
  if (!times) throw new JournalError('Запись бани не найдена.', 404);
  if (Number(record.staff_id) === CAFE.staffId) throw new JournalError('Заказ кафе не продлевается.', 409);
  if (Number(record.attendance ?? record.visit_attendance) === -1) throw new JournalError('Для записи со статусом «Не пришёл» продление недоступно.', 409);
  if (minutes !== 30 && minutes !== 60) throw new JournalError('Выберите продление на 30 минут или 1 час.');
  if (!extensionOptions(record, await scheduleRecords(day, true)).includes(minutes)) {
    throw new JournalError(`Для продления на ${minutes === 30 ? '30 мин' : '1 час'} и уборки до следующей брони недостаточно времени.`, 409);
  }
  const price = extensionPrice(Number(record.staff_id), minutes, (await getCatalog()).services);
  if (Number(expectedPrice) !== price) throw new JournalError(`Цена продления изменилась: теперь ${price} ₽. Обновите карточку.`, 409);
  const serviceId = EXTENSION_SERVICES[minutes];
  const previous = live(record.services);
  const current = previous.find((item) => Number(item.id) === serviceId);
  if (current && Math.abs(Number(current.cost_per_unit ?? current.manual_cost ?? current.first_cost) - price) >= 0.01) {
    throw new JournalError('Продление уже есть в визите с другой ценой. Уберите его или измените в YCLIENTS.', 409);
  }
  const next = current
    ? previous.map((item) => item === current ? { ...item, amount: (Number(item.amount) || 1) + 1 } : item)
    : [...previous, { id: serviceId, amount: 1, cost_per_unit: price, first_cost: price, manual_cost: price, cost: price, discount: 0 }];
  const bookedEnd = times.end + minutes * 60_000;
  const services = serviceBody(next, previous);
  await updateRecord(recordId, recordBody(record, { services, seance_length: (bookedEnd - times.start) / 1000 + CLEANING_SECONDS,
    technical_break_duration: CLEANING_SECONDS }))
    .catch((cause) => {
      if (cause instanceof YclientsReportsError && cause.status === 409) throw new JournalError('Для продления и уборки недостаточно свободного времени.', 409);
      throw cause;
    });
  const saved = await freshJournalRecord(recordId);
  const line = live(saved.services).find((item) => Number(item.id) === serviceId);
  if (Number(line?.amount ?? 0) !== Number(services.find((item) => Number(item.id) === serviceId)?.amount) || timing(saved)?.end !== bookedEnd) {
    throw new JournalError(changedMessage, 409);
  }
  assertStatusKept(saved, record, 'Продление сохранено');
  if (paymentsOf(saved) !== paymentsOf(record)) throw new JournalError(paymentsChanged, 409);
}

const extensionOnly = 'Продление добавляется только кнопкой «Автопродление»: цена берётся из тарифа бани.';
export async function plannedServices(record: RawRecord, staffId: number, inputs: unknown[]) {
  const next = live(record.services).map((item) => ({ ...item }));
  const expected = new Map<number, number>();
  let kitchen = false;
  if (!inputs.length) return { next, expected, kitchen };
  const kitchenIds = await currentKitchenServiceIds().catch(() => new Set<number>());
  const { services } = await getCatalog();
  let costRight: boolean | undefined;
  for (const raw of inputs) {
    const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const serviceId = idOf(input.service);
    if (Object.values(EXTENSION_SERVICES).some((id) => id === serviceId)) throw new JournalError(extensionOnly);
    const kind = serviceKind(serviceId, kitchenIds.has(serviceId));
    if (kind === 'rental') throw new JournalError('Основную аренду нельзя изменить в составе визита.');
    const service = services.find((item) => Number(item.id) === serviceId);
    if (!service || (kind !== 'kitchen' && service.staff?.length && !service.staff.some((item) => Number(item.id) === staffId))) {
      throw new JournalError('Услуга недоступна для выбранной бани.');
    }
    const quantity = idOf(input.quantity);
    if (quantity > 100) throw new JournalError('Слишком большое количество.');
    const fixedPrice = Number(service.price_min) > 0 && Number(service.price_min) === Number(service.price_max);
    if (!fixedPrice) {
      costRight ??= hasYclientsRight(await getYclientsRights(), 'record_form', 'records_services_cost_access');
      if (!costRight) throw new JournalError('В YCLIENTS требуется право на изменение стоимости услуг.', 403);
    }
    const price = fixedPrice ? Number(service.price_min) : moneyOf(input.price);
    const current = next.find((item) => Number(item.id) === serviceId);
    if (current && Math.abs(Number(current.cost_per_unit ?? current.manual_cost ?? current.first_cost) - price) >= 0.01) {
      throw new JournalError(`Для «${current.title ?? service.title ?? serviceId}» уже выбрана другая цена. Оставьте одну цену или разделите позиции в YCLIENTS.`);
    }
    if (current) {
      const before = Number(current.amount) || 1;
      const amount = before + quantity;
      const scale = (value?: number) => value === undefined ? undefined : value * amount / before;
      Object.assign(current, { amount, cost: scale(current.cost), cost_to_pay: scale(current.cost_to_pay) });
    } else {
      next.push({ id: serviceId, title: service.title, amount: quantity, cost_per_unit: price, first_cost: price, manual_cost: price, cost: price * quantity, discount: 0 });
    }
    expected.set(serviceId, Number(next.find((item) => Number(item.id) === serviceId)!.amount));
    if (kind === 'kitchen') kitchen = true;
  }
  return { next, expected, kitchen };
}

export async function changeJournal(body: Record<string, unknown>, identity: { role: string; login: string }) {
  const action = body.action;
  if (action === 'book') {
    const bath = DEFAULT_BATHS.find((item) => item.id === body.bath);
    const tariff = bath?.bookingServices.find((item) => item.serviceId === Number(body.service));
    if (!bath || !tariff) throw new JournalError('Выберите баню и тариф.');
    const date = str(body.date, 10);
    const datetime = localStart(date, str(body.time, 5), identity.role);
    const name = str(body.name, 80);
    const phone = str(body.phone, 40).replace(/[^+\d]/g, '');
    if (!name || !/^\+?\d{10,15}$/.test(phone)) throw new JournalError('Укажите имя и полный телефон.');
    const email = str(body.email, 150);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new JournalError('Некорректная электронная почта.');
    const apiId = str(body.requestId, 36);
    if (!/^[\da-f-]{36}$/i.test(apiId)) throw new JournalError('Обновите форму записи.');
    const records = await scheduleRecords(date, true);
    if (records.some((record) => record.api_id === apiId && Number(record.staff_id) === bath.staffId)) return;
    const length = tariff.durationMinutes * 60 + CLEANING_SECONDS;
    noOverlap(records, bath.staffId, Date.parse(datetime), length);
    const client = {
      name, phone, email, surname: str(body.surname, 80), patronymic: str(body.patronymic, 80),

    };
    const agreements = {
      ...(body.personalConsent === true ? { is_personal_data_processing_allowed: true } : {}),
      ...(body.marketingConsent === true ? { is_newsletter_allowed: true } : {}),
    };
    const response = await yclientsRequest<RawRecord[] | RawRecord>(`/records/${company}`, { method: 'POST', body: JSON.stringify({
      staff_id: bath.staffId, services: [{ id: tariff.serviceId }], client, datetime, seance_length: length,
      technical_break_duration: CLEANING_SECONDS, save_if_busy: false, comment: str(body.comment, 1000),
      api_id: apiId, ...(Object.keys(agreements).length ? { client_agreements: agreements } : {}), ...noReminders,
    }) });
    const result = Array.isArray(response) ? response[0] : response;
    if (!result?.id) throw new JournalError(changedMessage, 502);
    const saved = await freshJournalRecord(result.id);
    const times = timing(saved);
    if (!times || saved.staff_id !== bath.staffId || times.start !== Date.parse(datetime)
      || times.end - times.start !== tariff.durationMinutes * 60_000 || times.cleanUntil - times.end !== CLEANING_SECONDS * 1000) {
      throw new JournalError('Запись создана, но YCLIENTS вернул другое расписание или длительность. Проверьте журнал перед повтором.', 409);
    }
    return;
  }

  const recordId = idOf(body.id);
  const record = await freshJournalRecord(recordId);
  const bath = [...bathDefinitions, CAFE].find((item) => item.staffId === Number(record.staff_id));
  const times = timing(record);
  if (!bath || !times || record.deleted) throw new JournalError('Запись бани не найдена.', 404);
  const originalDate = validDay(localDate(times.start), identity.role);
  if (['deleteService', 'kitchenComment', 'replaceRental', 'move'].includes(String(action))) assertVisitEditable(record);
  if (action === 'status') assertStatusChangeAllowed(record);
  if (journalVersion(record) !== body.version) throw new JournalError('Запись изменилась. Обновите журнал и повторите действие.', 409);
  if (action === 'autoExtend') return autoExtend(record, Number(body.minutes), originalDate, body.expectedPrice);
  if (action === 'status') {
    if (![-1, 0, 1, 2].includes(Number(body.status))) throw new JournalError('Недопустимый статус.');
    if (Number(record.attendance ?? record.visit_attendance) === -1 && Number(body.status) !== -1) {
      noOverlap(await scheduleRecords(originalDate, true), bath.staffId, times.start, (times.cleanUntil - times.start) / 1000, recordId);
    }
    await updateVisit(record, { attendance: Number(body.status) });
    const saved = await freshJournalRecord(recordId);
    if (Number(saved.attendance ?? saved.visit_attendance) !== Number(body.status)) throw new JournalError(changedMessage, 409);
    if (contents(saved) !== contents(record)) throw new JournalError(paymentsChanged.replace('оплаты визита', 'состав или оплаты визита'), 409);
    return;
  }
  if (action === 'move') {
    if (bath.id === CAFE.id) throw new JournalError('Запись кафе переносится в YCLIENTS.', 409);
    const date = str(body.date, 10);
    const datetime = localStart(date, str(body.time, 5), identity.role);
    const target = bathDefinitions.find((item) => item.id === (body.bath ?? bath.id));
    if (!target) throw new JournalError('Выберите баню.');
    const seconds = (times.cleanUntil - times.start) / 1000;
    const swap = target.staffId === bath.staffId ? null : await rentalSwap(record, target);
    noOverlap(await scheduleRecords(date, true), target.staffId, Date.parse(datetime), seconds, recordId);
    await updateRecord(recordId, recordBody(record, { staff_id: target.staffId, datetime: datetime.slice(0, 19).replace('T', ' '),
      ...(swap ? { services: swap.services } : {}) }))
      .catch((cause) => {
        if (cause instanceof YclientsReportsError && (cause.status === 401 || cause.status === 403)) {
          throw new JournalError(`${cause.message.replace(/\.?$/, '.')} Для переноса подключению нужно право «Изменять сотрудника и время записи».`, 403);
        }
        throw cause;
      });
    const saved = await freshJournalRecord(recordId);
    const slot = timing(saved);
    if (!slot || slot.start !== Date.parse(datetime) || Number(saved.staff_id) !== target.staffId ||
        slot.end - slot.start !== times.end - times.start || slot.cleanUntil - slot.start !== seconds * 1000) throw new JournalError(changedMessage, 409);
    if (swap) {
      const ids = live(saved.services).map((item) => Number(item.id));
      if (!ids.includes(swap.to) || ids.includes(swap.from)) throw new JournalError(changedMessage, 409);
      assertStatusKept(saved, record, 'Перенос сохранён');
      if (paymentsOf(saved) !== paymentsOf(record)) throw new JournalError(paymentsChanged, 409);
      const rest = (r: RawRecord, rental: number) => contents({ ...r, services: live(r.services).filter((item) => Number(item.id) !== rental)
        .map((item) => ({ ...item, cost_to_pay: 0, cost: 0 })) });
      if (rest(saved, swap.to) !== rest(record, swap.from)) throw new JournalError(changedMessage, 409);
      return;
    }
    if (contents(saved) !== contents(record)) throw new JournalError(paymentsChanged.replace('оплаты визита', 'состав или оплаты визита'), 409);
    return;
  }
  if (action === 'replaceRental') {
    assertVisitEditable(record);
    const tariffs = DEFAULT_BATHS.find((item) => item.staffId === bath.staffId)?.bookingServices ?? [];
    const target = tariffs.find((item) => item.serviceId === Number(body.service));
    const services = live(record.services);
    const rental = services.find((item) => serviceKind(Number(item.id)) === 'rental');
    const before = tariffs.find((item) => item.serviceId === Number(rental?.id));
    if (!target || !rental || !before) throw new JournalError('Выберите тариф аренды этой бани.');
    if (target.serviceId === before.serviceId) throw new JournalError('Этот тариф уже в записи.', 409);
    await assertNoDiscount(record, rental, 'смените тариф');
    const bookedEnd = times.end + (target.durationMinutes - before.durationMinutes) * 60_000;
    if (bookedEnd <= times.start) throw new JournalError('Не удалось рассчитать новую длительность.', 409);
    if (overlapsBooking(await scheduleRecords(originalDate, true), bath.staffId, times.start, bookedEnd + CLEANING_SECONDS * 1000, recordId)) {
      throw new JournalError(`Для тарифа «${target.label}» недостаточно свободного времени с учётом уборки.`, 409);
    }
    const price = Number((await getCatalog()).services.find((item) => Number(item.id) === target.serviceId)?.price_min);
    if (!(price > 0)) throw new JournalError('В YCLIENTS не указана цена тарифа.', 409);
    const card = journalCard(record, [])!;
    if (record.finance_transactions === undefined) throw new JournalError('YCLIENTS не вернул оплаты визита. Сверьте баланс в YCLIENTS.', 409);
    if (Math.round((card.total - (Number(rental.cost_to_pay ?? rental.cost) || 0) + price - card.paid) * 100) < 0) {
      throw new JournalError(refundFirst, 409);
    }
    const next = services.map((item) => item === rental
      ? { id: target.serviceId, amount: 1, cost_per_unit: price, first_cost: price, manual_cost: price, cost: price, discount: 0 } : item);
    await updateRecord(recordId, recordBody(record, { services: serviceBody(next, services),
      seance_length: (bookedEnd - times.start) / 1000 + CLEANING_SECONDS, technical_break_duration: CLEANING_SECONDS }))
      .catch((cause) => {
        if (cause instanceof YclientsReportsError && cause.status === 409) throw new JournalError('Недостаточно свободного времени с учётом уборки.', 409);
        throw cause;
      });
    const saved = await freshJournalRecord(recordId);
    if (timing(saved)?.end !== bookedEnd || !live(saved.services).some((item) => Number(item.id) === target.serviceId)) throw new JournalError(changedMessage, 409);
    if (paymentsOf(saved) !== paymentsOf(record)) throw new JournalError(paymentsChanged, 409);
    return;
  }
  if (action === 'kitchenComment') {
    if (Number(record.attendance ?? record.visit_attendance) === -1) throw new JournalError('Визит закрыт для изменений.', 409);
    await setKitchenComment(recordId, str(body.kitchenComment, 300));
    return;
  }
  if (action !== 'deleteService') throw new JournalError('Неизвестное действие.');
  if (Number(record.attendance ?? record.visit_attendance) === -1) {
    throw new JournalError('Для записи со статусом «Не пришёл» состав заблокирован.', 409);
  }
  const serviceId = idOf(body.service);
  const kitchenIds = await currentKitchenServiceIds().catch(() => new Set<number>());
  const kind = serviceKind(serviceId, kitchenIds.has(serviceId));
  if (kind === 'rental') throw new JournalError('Основную аренду нельзя изменить в составе визита.');
  const previous = live(record.services);
  const current = previous.find((item) => Number(item.id) === serviceId);
  if (!current) throw new JournalError('Позиция уже удалена. Обновите журнал.', 409);
  const minutes = serviceId === EXTENSION_SERVICES[30] ? 30 : serviceId === EXTENSION_SERVICES[60] ? 60 : 0;
  const card = journalCard(record, [])!;
  const item = card.services.find((entry) => entry.id === serviceId)!;
  if (record.finance_transactions === undefined || (record.paid_full && card.payments.length === 0)) {
    throw new JournalError('YCLIENTS не вернул оплаты визита. Сверьте баланс в YCLIENTS.', 409);
  }
  if (Math.round((card.total - item.total - card.paid) * 100) < 0) {
    throw new JournalError('Без этой позиции сумма станет меньше уже оплаченной. Сначала оформите возврат.', 409);
  }
  const bookedEnd = times.end - minutes * item.quantity * 60_000;
  if (bookedEnd <= times.start) throw new JournalError('Не удалось рассчитать длительность без продления.', 409);
  const next = previous.filter((entry) => Number(entry.id) !== serviceId);
  const cleaning = minutes ? CLEANING_SECONDS : (times.cleanUntil - times.end) / 1000;
  await updateRecord(recordId, recordBody(record, { services: serviceBody(next, previous), seance_length: (bookedEnd - times.start) / 1000 + cleaning,
    technical_break_duration: cleaning }));
  const refreshed = await freshJournalRecord(recordId);
  if (live(refreshed.services).some((entry) => Number(entry.id) === serviceId) || (minutes && timing(refreshed)?.end !== bookedEnd)) {
    throw new JournalError(changedMessage, 409);
  }
  assertStatusKept(refreshed, record, 'Позиция удалена');
  if (paymentsOf(refreshed) !== paymentsOf(record)) throw new JournalError(paymentsChanged, 409);
  if (kind === 'kitchen' || kind === 'extension') {
    await logAdminOperation({
      key: `visit:${recordId}:${serviceId}:${String(body.version)}`, action: kind === 'kitchen' ? 'Удалена позиция кухни' : 'Удалено продление',
      entityId: Number(record.visit_id) || recordId, actor: identity.login,
      fields: { Баня: bath.title, Позиция: current.title ?? String(serviceId), Количество: current.amount ?? 1, Сумма: Number(current.cost_to_pay ?? current.cost) || 0 },
    });
  }
}

export function journalError(error: unknown) {
  if (error instanceof JournalError) return { status: error.status, message: error.message };
  if (error instanceof YclientsReportsError) {
    if (error.status >= 400 && error.status < 500) return { status: error.status, message: error.message };
    return { status: 502, message: error.code === 'yclients_not_configured' ? error.message : changedMessage };
  }
  return { status: 500, message: 'Не удалось завершить операцию. Проверьте состояние перед повтором.' };
}
