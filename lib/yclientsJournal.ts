import { createHash } from 'node:crypto';
import { isValidIsoDate, shiftIsoDate } from './adminDateRange.ts';
import { CAFE, DEFAULT_BATHS, bathDefinitions, type BookingService } from './yclientsConfig.ts';
import { getRecords, isInternalTransfer, type RawRecord, type RawRecordService } from './yclientsReports.ts';
import { BANYA_MORE_FINANCE_SOLD_ITEM_ENTRIES } from './yclientsFinanceConfig.ts';
import { clock, localDate, parseYclientsTime } from './workerRecords.ts';
import { DEFAULT_MIN_BOOKING_MINUTES } from './freeWindows.ts';

const MINUTE = 60_000;
export const CLEANING_SECONDS = 1800;
const serviceRows = new Map(BANYA_MORE_FINANCE_SOLD_ITEM_ENTRIES);

export class JournalError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const validDay = (date: string, role: string) => {
  if (!isValidIsoDate(date)) throw new JournalError('Выберите корректную дату.');
  if (role === 'admin' && date < shiftIsoDate(localDate(Date.now()), -1)) {
    throw new JournalError('Администратору доступны вчера, сегодня и будущие даты.', 403);
  }
  return date;
};

export const isScheduled = (record: RawRecord) => !record.deleted && Number(record.attendance ?? record.visit_attendance) !== -1;
const duration = (record: RawRecord) => Math.max(0, Number(record.seance_length ?? record.length) || 0);
export const timing = (record: RawRecord) => {
  const start = parseYclientsTime(record.datetime ?? record.date);
  if (start === null || !duration(record)) return null;
  const cleaning = Math.min(duration(record), Math.max(0, Number(record.technical_break_duration) || 0));
  return { start, end: start + (duration(record) - cleaning) * 1000, cleanUntil: start + duration(record) * 1000 };
};
export const overlapsBooking = (records: RawRecord[], staffId: number, start: number, end: number, except?: number) =>
  records.some((record) => {
    if (!isScheduled(record) || Number(record.staff_id) !== staffId || Number(record.id) === except) return false;
    const times = timing(record);
    return times !== null && times.start < end && start < times.cleanUntil;
  });

export function extensionLimit(record: RawRecord, records: RawRecord[], day: string) {
  const t = timing(record);
  if (!t || !isScheduled(record)) return 0;
  let stop = Date.parse(shiftIsoDate(day, 2) + 'T00:00:00+10:00');
  for (const other of records) {
    if (Number(other.staff_id) !== Number(record.staff_id) || Number(other.id) === Number(record.id) || !isScheduled(other)) continue;
    const slot = timing(other);
    if (slot && slot.cleanUntil > t.end) stop = Math.min(stop, slot.start);
  }
  return Math.max(0, Math.floor((stop - t.end - CLEANING_SECONDS * 1000) / (30 * MINUTE)) * 30);
}

export function extensionOptions(record: RawRecord, records: RawRecord[]) {
  const times = timing(record);
  return !times || !isScheduled(record) ? [] : [30, 60].filter((minutes) => !overlapsBooking(records,
    Number(record.staff_id), times.end, times.end + minutes * MINUTE + CLEANING_SECONDS * 1000, Number(record.id)));
}

export const isPriceRange = (service: { price_max?: number | null } | null | undefined, price: number) =>
  service?.price_max != null && Number(service.price_max) !== price;

export function extensionPrice(bathStaffId: number, minutes: 30 | 60, services: Array<{ id?: number | string; price_min?: number; price_max?: number | null }>) {
  const tariff = DEFAULT_BATHS.find((bath) => bath.staffId === bathStaffId)?.bookingServices.find((item) => item.durationMinutes === 120);
  const service = services.find((item) => Number(item.id) === tariff?.serviceId);
  const price = Number(service?.price_min);
  if (!tariff || !(price > 0)) throw new JournalError('В YCLIENTS не указана цена тарифа бани.', 409);
  if (isPriceRange(service, price)) {
    throw new JournalError('У тарифа бани в YCLIENTS цена задана диапазоном: стоимость продления не рассчитать.', 409);
  }
  return Math.round(price / 2 * minutes / 60 * 100) / 100;
}

export function equivalentRental(fromServiceId: number, targetBathStaffId: number): BookingService | null {
  const from = DEFAULT_BATHS.flatMap((bath) => bath.bookingServices).find((item) => item.serviceId === fromServiceId);
  const target = DEFAULT_BATHS.find((bath) => bath.staffId === targetBathStaffId);
  return (from && target?.bookingServices.find((item) => item.durationMinutes === from.durationMinutes)) || null;
}

const clean = (value: unknown) => typeof value === 'string' ? value.trim() : '';
export const serviceKind = (id: number, kitchen = false) => {
  if (id === 20897517 || id === 20898666) return 'extension';
  const row = serviceRows.get(`service:${id}`);
  if (kitchen || row === 'revenue.kitchen') return 'kitchen';
  return DEFAULT_BATHS.some((bath) => bath.serviceId === id || bath.bookingServices.some((item) => item.serviceId === id))
    ? 'rental' : 'service';
};
const line = (item: RawRecordService) => {
  const id = Number(item.id);
  const quantity = Number(item.amount) || 1;
  const unit = Number(item.cost_per_unit ?? item.first_cost ?? item.manual_cost) || 0;
  return {
    id, title: clean(item.title) || `Услуга №${id}`, quantity, unit, discount: Number(item.discount) || 0,
    total: Number(item.cost_to_pay ?? item.cost ?? unit * quantity) || 0, kind: serviceKind(id, item.is_kitchen),
  };
};

export const journalVersion = (record: RawRecord) => createHash('sha256').update(JSON.stringify([
  record.id, record.last_change_date, record.datetime, record.staff_id, record.attendance, record.comment,
  record.seance_length, record.technical_break_duration,
  record.services?.filter((item) => !item.deleted).map((item) => [Number(item.id), Number(item.amount ?? 1), Number(item.cost_to_pay ?? item.cost ?? 0)]),
  record.goods_transactions?.filter((item) => !item.deleted).map((item) => [Number(item.id), Number(item.amount), Number(item.cost_to_pay ?? item.cost ?? 0)]),
  record.finance_transactions?.filter((item) => !item.deleted).map((item) => [Number(item.id), Number(item.amount)]).sort((a, b) => a[0] - b[0]),
])).digest('hex');

export function journalCard(record: RawRecord, records: RawRecord[], day?: string) {
  const bath = [...bathDefinitions, CAFE].find((item) => item.staffId === Number(record.staff_id));
  const times = timing(record);
  if (!bath || !times || !record.id || record.deleted) return null;
  const cafe = bath.id === CAFE.id;
  const services = (record.services ?? []).filter((service) => !service.deleted).map(line);
  const goods = (record.goods_transactions ?? []).filter((item) => !item.deleted).map((item) => ({
    id: Number(item.id), title: clean(item.title) || `Товар №${item.good_id}`, quantity: Math.abs(Number(item.amount) || 0),
    total: Number(item.cost_to_pay ?? item.cost ?? Math.abs(Number(item.amount) || 0) * Number(item.price ?? item.cost_per_unit ?? 0)) || 0,
  }));
  const payments = (record.finance_transactions ?? []).filter((tx) => !tx.deleted && !isInternalTransfer(tx))
    .map((tx) => ({ id: Number(tx.id), amount: Number(tx.amount) || 0, title: clean(tx.account?.title), date: clean(tx.date) }));
  const total = [...services, ...goods].reduce((sum, item) => sum + Math.round(item.total * 100), 0) / 100;
  const paid = payments.reduce((sum, item) => sum + Math.round(item.amount * 100), 0) / 100;
  return {
    ...times, maxExtension: cafe ? 0 : extensionLimit(record, records, day ?? localDate(times.start)), id: record.id, version: journalVersion(record), bathId: bath.id, bath: bath.title,
    status: Number(record.attendance ?? record.visit_attendance ?? 0), online: Boolean(record.online), extensions: cafe ? [] : extensionOptions(record, records),
    client: { id: Number(record.client?.id) || 0, name: clean(record.client?.name), phone: clean(record.client?.phone) },
    comment: clean(record.comment), clientComment: clean(record.client?.comment), kitchenComment: clean(record.kitchen_comment),
    services, goods, total, paid, balance: record.paid_full ? 0 : Math.max(0, Math.round((total - paid) * 100) / 100), payments,
  };
}
export type JournalCard = NonNullable<ReturnType<typeof journalCard>>;

export function scheduleText(records: RawRecord[], date: string, kind: 'free' | 'busy', now = Date.now()) {
  if (kind === 'busy') {
    const lines = records.filter((record) => bathDefinitions.some((bath) => bath.staffId === Number(record.staff_id)) && isScheduled(record))
      .flatMap((record) => { const time = timing(record); return time && localDate(time.start) === date ? [time] : []; })
      .sort((a, b) => a.start - b.start || a.end - b.end)
      .map((time) => `${clock(time.start)} - ${clock(time.end)}`);
    return lines.join('\n') || 'Записей нет';
  }
  const day = Date.parse(`${date}T00:00:00+10:00`);
  const firstFree = Math.max(day, Math.ceil(now / (30 * MINUTE)) * 30 * MINUTE);
  const minFree = DEFAULT_MIN_BOOKING_MINUTES * MINUTE;
  const end = day + 24 * 60 * MINUTE;
  const at = (time: number) => time === end ? '24:00' : clock(time);
  const label = (start: number, endTime: number) => `с ${at(start)} до ${at(endTime)}`;
  const text = bathDefinitions.map((bath) => {
    const horizon = kind === 'free' ? end + 24 * 60 * MINUTE : end;
    const intervals = records.filter((record) => Number(record.staff_id) === bath.staffId && isScheduled(record))
      .flatMap((record) => {
        const time = timing(record);
        if (!time) return [];
        const start = kind === 'free' ? time.start : Math.max(day, time.start);
        const stop = Math.min(end, kind === 'free' ? time.cleanUntil : time.end);
        return Math.max(day, start) < stop || (kind === 'free' && start >= end && start < horizon) ? [{ start, stop }] : [];
      }).sort((a, b) => a.start - b.start);
    const lines: string[] = [];
    {
      let cursor = firstFree;
      let open = true;
      for (const interval of intervals) {
        if (cursor >= end) { open = false; break; }
        const until = interval.start - CLEANING_SECONDS * 1000;
        if (until >= end) {
          if (until - cursor >= minFree) lines.push(cursor === day ? 'полностью свободна' : until > end ? `с ${at(cursor)}` : label(cursor, end));
          open = false;
          break;
        }
        if (until - cursor >= minFree) lines.push(label(cursor, until));
        cursor = Math.max(cursor, interval.stop);
      }
      if (open && end - cursor >= minFree) lines.push(cursor === day ? 'полностью свободна' : `с ${at(cursor)}`);
    }
    return `${bath.title}\n${lines.join('\n') || 'Свободных окон нет'}`;
  }).join('\n\n');
  return `Свободные окна на ${date.split('-').reverse().join('.')}\n\n${text}`;
}

export function workerBusyByBath(records: RawRecord[], date: string) {
  const from = Date.parse(`${date}T06:00:00+10:00`);
  const to = from + 24 * 60 * MINUTE;
  return bathDefinitions.map((bath) => ({
    bathId: bath.id,
    bathTitle: bath.title,
    intervals: records.filter((record) => Number(record.staff_id) === bath.staffId && isScheduled(record) && Number(record.id))
      .flatMap((record) => { const time = timing(record); return time && time.start >= from && time.start < to ? [{ recordId: Number(record.id), start: time.start, end: time.end }] : []; })
      .sort((a, b) => a.start - b.start),
  })).filter((bath) => bath.intervals.length);
}

export async function scheduleRecords(date: string, force = false) {
  return getRecords(shiftIsoDate(date, -1), shiftIsoDate(date, 1), force);
}

export function visibleJournalCards(records: RawRecord[], date: string, kitchenIds?: Set<number>) {
  return records.flatMap((record) => {
    const card = journalCard(kitchenIds ? {
      ...record, services: record.services?.map(service => ({ ...service, is_kitchen: kitchenIds.has(Number(service.id)) || service.is_kitchen })),
    } : record, records, date);
    return card && (localDate(card.start) === date || (localDate(card.start) < date && localDate(card.end - 1) >= date)) ? [card] : [];
  }).sort((a, b) => a.start - b.start || a.id - b.id);
}
