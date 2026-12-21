import { API_BASE, YCLIENTS_COMPANY_ID as COMPANY_ID, DEFAULT_BATHS, type BathConfig, type BookingService } from './yclientsConfig.ts';
import {
  cachedYclientsValue,
  fetchYclientsWithRetry,
  yclientsCacheTtlMs,
} from './yclientsTransport.ts';
import { buildExactAvailabilitySlotDays, carryoverEndMinutes } from './availabilitySlotStatus.ts';
import { vladivostokDate } from './vladivostokTime.ts';
import { parseYclientsTime } from './workerRecords.ts';

type YclientsEnvelope<T> = {
  success?: boolean;
  data?: T;
  meta?: unknown;
};

type RawTimeSlot =
  | string
  | {
      time?: string;
      datetime?: string;
      seance_date?: string;
      timestamp?: number;
      staff_id?: number;
      staff_name?: string;
      service_id?: number;
      service_title?: string;
    };

type RawRecord = {
  id?: number;
  staff_id?: number;
  datetime?: string;
  date?: string;
  seance_length?: number;
  length?: number;
  technical_break_duration?: number;
  deleted?: boolean | number;
  attendance?: number;
  visit_attendance?: number;
};

const isNoShow = (record: RawRecord) =>
  Number(record.attendance ?? record.visit_attendance) === -1;

export type PublicSlot = {
  time: string;
  available: boolean;
  canStartBooking?: boolean;
  status?: 'free' | 'busy' | 'cleaning';
  service?: string;
  serviceId?: number;
  staff?: string;
  staffId?: number;
};

export type PublicDay = {
  date: string;
  label: string;
  weekday: string;
  freeCount: number;
  carryoverEndMinutes?: number | null;
  slots: PublicSlot[];
};

export type PublicBath = {
  id: string;
  title: string;
  freeCount: number;
  staffId: number;
  bookingServices: BookingService[];
  days: PublicDay[];
};

const TIMEZONE = 'Asia/Vladivostok';
export const BOOKING_URL = process.env.YCLIENTS_BOOKING_URL ?? 'https://n1437834.yclients.com/';
const BUSINESS_START = '00:00';
const BUSINESS_END = '23:30';
const SLOT_STEP_MINUTES = 30;
const formatDate = (date: Date) => vladivostokDate(date);

const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);

const dayLabel = (date: string) =>
  new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    timeZone: TIMEZONE,
  }).format(new Date(`${date}T00:00:00+10:00`));

const weekdayLabel = (date: string) =>
  new Intl.DateTimeFormat('ru-RU', {
    weekday: 'short',
    timeZone: TIMEZONE,
  }).format(new Date(`${date}T00:00:00+10:00`));

const makeDayTimes = () => {
  const [startHour, startMinute] = BUSINESS_START.split(':').map(Number);
  const [endHour, endMinute] = BUSINESS_END.split(':').map(Number);
  const result: string[] = [];
  let cursor = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;

  while (cursor <= end) {
    const hours = `${Math.floor(cursor / 60)}`.padStart(2, '0');
    const minutes = `${cursor % 60}`.padStart(2, '0');
    result.push(`${hours}:${minutes}`);
    cursor += SLOT_STEP_MINUTES;
  }

  return result;
};

const countBookableSlots = (slots: PublicSlot[]) =>
  slots.filter((slot) => slot.available && slot.canStartBooking !== false).length;

const normalizeEnvelope = <T>(payload: YclientsEnvelope<T> | T): T => {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as YclientsEnvelope<T>).data as T;
  }

  return payload as T;
};

const partnerToken = () => process.env.YCLIENTS_PARTNER_TOKEN ?? process.env.YCLIENTS_API_KEY;

const authHeaders = () => {
  const userToken = process.env.YCLIENTS_USER_TOKEN;

  return {
    Accept: 'application/vnd.yclients.v2+json',
    'Content-Type': 'application/json',
    Authorization: userToken ? `Bearer ${partnerToken()}, User ${userToken}` : `Bearer ${partnerToken()}`,
  };
};

async function fetchYclients<T>(path: string, fresh = false): Promise<T | null> {
  const authScope = process.env.YCLIENTS_USER_TOKEN ? 'user' : 'partner';
  try {
    return await cachedYclientsValue(`availability:${fresh ? 'watch:' : ''}${authScope}:${path}`, fresh ? 0 : yclientsCacheTtlMs(path), async () => {
      const response = await fetchYclientsWithRetry(`${API_BASE}${path}`, {
        cache: 'no-store',
        headers: authHeaders(),
      });
      if (!response.ok) throw new Error(`YCLIENTS responded with ${response.status}`);
      const json = (await response.json()) as YclientsEnvelope<T> | T;
      return normalizeEnvelope<T>(json);
    });
  } catch {
    return null;
  }
}

async function fetchRecords(from: string, to: string, fresh = false) {
  const records: RawRecord[] = [];
  for (let page = 1; page <= 100; page += 1) {
    const query = new URLSearchParams({
      page: String(page),
      count: '200',
      start_date: from,
      end_date: to,
    });
    const batch = await fetchYclients<RawRecord[]>(`/records/${COMPANY_ID}?${query}`, fresh);
    if (!batch) throw new Error(`YCLIENTS records request failed for ${from} — ${to}`);
    records.push(...batch);
    if (batch.length < 200) break;
    if (page === 100) throw new Error(`YCLIENTS records response is truncated for ${from} — ${to}`);
  }
  return records.filter((record) => record.deleted !== true && record.deleted !== 1 && !isNoShow(record));
}

const timeFromSlot = (slot: RawTimeSlot) => {
  if (typeof slot === 'string') {
    return normalizeTime(slot);
  }

  const value = slot.time ?? slot.datetime ?? slot.seance_date;

  if (value) {
    return normalizeTime(value);
  }

  if (slot.timestamp) {
    return new Intl.DateTimeFormat('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: TIMEZONE,
    }).format(new Date(slot.timestamp * 1000));
  }

  return null;
};

const normalizeTime = (value: string) => {
  const match = value.match(/(\d{1,2}):(\d{2})/);

  if (!match) {
    return null;
  }

  return `${match[1].padStart(2, '0')}:${match[2]}`;
};

async function runPool<T>(tasks: (() => Promise<T>)[], limit: number) {
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async (_, workerIndex) => {
    for (let index = workerIndex; index < tasks.length; index += limit) {
      await tasks[index]();
    }
  });

  await Promise.all(workers);
}

async function fetchFreeSlots(date: string, services: { id: number; title: string }[], staff: { id: number; name: string }[], fresh = false) {
  const slots = new Map<string, PublicSlot>();
  const staffCandidates = staff.length > 0 ? staff : [{ id: 0, name: 'Любой специалист' }];
  const tasks = services.flatMap(() =>
    staffCandidates.map(() => async () => undefined),
  );

  let taskIndex = 0;
  let successfulRequests = 0;
  let failedRequests = 0;

  services.forEach((service) => {
    staffCandidates.forEach((person) => {
      tasks[taskIndex] = async () => {
        const payload = await fetchYclients<RawTimeSlot[] | { times?: RawTimeSlot[]; slots?: RawTimeSlot[] }>(
          `/book_times/${COMPANY_ID}/${person.id}/${date}?service_ids[]=${service.id}`, fresh,
        );

        if (!payload) {
          failedRequests += 1;
          return;
        }

        successfulRequests += 1;
        const rawSlots = Array.isArray(payload) ? payload : payload?.times ?? payload?.slots ?? [];

        rawSlots.forEach((slot) => {
          const time = timeFromSlot(slot);

          if (!time) {
            return;
          }

          slots.set(time, {
            time,
            available: true,
            canStartBooking: true,
            service: service.title,
            serviceId: service.id,
            staff: typeof slot === 'string' ? person.name : slot.staff_name ?? person.name,
            staffId: person.id,
          });
        });
      };
      taskIndex += 1;
    });
  });

  await runPool(tasks, 4);

  if (failedRequests > 0 || successfulRequests === 0) {
    throw new Error(`YCLIENTS availability request failed for ${date}`);
  }

  return slots;
}

async function buildBathAvailability(bath: BathConfig, dates: string[], records: RawRecord[]): Promise<PublicBath> {
  const service = { id: bath.serviceId, title: bath.title };
  const staff = { id: bath.staffId, name: bath.title };
  const lookaheadDate = formatDate(addDays(new Date(`${dates[dates.length - 1]}T00:00:00+10:00`), 1));
  const datesWithLookahead = [...dates, lookaheadDate];
  const freeSlotsByDay = new Array<Map<string, PublicSlot>>(datesWithLookahead.length);
  await runPool(
    datesWithLookahead.map((date, index) => async () => {
      freeSlotsByDay[index] = await fetchFreeSlots(date, [service], [staff]);
    }),
    4,
  );
  const slotDays: PublicSlot[][] = buildExactAvailabilitySlotDays({
    dates: datesWithLookahead,
    dayTimes: makeDayTimes(),
    freeStartSlotsByDay: freeSlotsByDay,
    records,
    staffId: bath.staffId,
    slotStepMinutes: SLOT_STEP_MINUTES,
  });
  const days = dates.map((date, index) => {
    const slots = slotDays[index] ?? [];

    return {
      date,
      label: dayLabel(date),
      weekday: weekdayLabel(date),
      freeCount: countBookableSlots(slots),
      carryoverEndMinutes: carryoverEndMinutes(records, bath.staffId, date),
      slots,
    };
  });

  return {
    id: bath.id,
    title: bath.title,
    freeCount: days.reduce((sum, day) => sum + day.freeCount, 0),
    staffId: bath.staffId,
    bookingServices: bath.bookingServices,
    days,
  };
}

function mergeBathDays(baths: PublicBath[], dates: string[]): PublicDay[] {
  return dates.map((date) => {
    const dayByBath = baths
      .map((bath) => ({
        bath,
        day: bath.days.find((item) => item.date === date),
      }))
      .filter((item): item is { bath: PublicBath; day: PublicDay } => Boolean(item.day));

    const slots = makeDayTimes().map((time) => {
      const availableBath = dayByBath.find(({ day }) => day.slots.some((slot) => slot.time === time && slot.available));

      return availableBath
        ? {
            time,
            available: true,
            canStartBooking: availableBath.day.slots.some((slot) => slot.time === time && slot.canStartBooking),
            status: 'free' as const,
            service: availableBath.bath.title,
            serviceId: availableBath.bath.bookingServices[0]?.serviceId,
            staff: availableBath.bath.title,
            staffId: availableBath.bath.staffId,
          }
        : { time, available: false, canStartBooking: false, status: 'busy' as const };
    });

    return {
      date,
      label: dayLabel(date),
      weekday: weekdayLabel(date),
      freeCount: countBookableSlots(slots),
      slots,
    };
  });
}


export function recordsAround(date: string) {
  const day = new Date(date + 'T00:00:00+10:00');
  return fetchRecords(formatDate(addDays(day, -1)), formatDate(addDays(day, 2)), true);
}

export async function bathIntervalFree(id: string, date: string, start: number, end: number, load = recordsAround) {
  const bath = DEFAULT_BATHS.find(b => b.id === id);
  if (!bath) throw new Error('Баня не найдена.');
  const records = await load(date);
  return !records.some((record) => {
    if (Number(record.staff_id) !== bath.staffId) return false;
    const from = parseYclientsTime(record.datetime ?? record.date);
    const length = Number(record.seance_length ?? record.length) || 0;
    return from !== null && length > 0 && from < end && start < from + length * 1000;
  });
}

export const isAvailabilityConfigured = () => Boolean(partnerToken());

export async function loadAvailability(from: string, days: number): Promise<{ baths: PublicBath[]; days: PublicDay[] } | null> {
  const start = new Date(`${from}T00:00:00+10:00`);
  const bathConfigs = DEFAULT_BATHS.filter((bath) => Number.isFinite(bath.serviceId) && Number.isFinite(bath.staffId));
  if (bathConfigs.length === 0) return null;

  const dates = Array.from({ length: days }, (_, index) => formatDate(addDays(start, index)));
  const recordsFrom = formatDate(addDays(start, -1));
  const recordsTo = formatDate(addDays(start, days));
  const records = await fetchRecords(recordsFrom, recordsTo);
  const baths = await Promise.all(bathConfigs.map((bath) => buildBathAvailability(bath, dates, records)));
  return { baths, days: mergeBathDays(baths, dates) };
}
