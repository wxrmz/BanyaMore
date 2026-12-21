export const BATH_IDS = ['small', 'big-1', 'big-2'] as const;
export type BathId = (typeof BATH_IDS)[number];

export const BATH_NAMES: Record<BathId, string> = {
  small: 'Малая баня',
  'big-1': 'Большая баня №1',
  'big-2': 'Большая баня №2',
};

export const isBathId = (value: unknown): value is BathId => typeof value === 'string' && (BATH_IDS as readonly string[]).includes(value);

type Slot = { time: string; available?: boolean; canStartBooking?: boolean; status?: string };
type BookingService = { durationMinutes: number; serviceId: number };
export type AvailabilityBathLike = {
  id: string;
  title?: string;
  staffId?: number;
  bookingServices?: BookingService[];
  days: Array<{ date: string; slots?: Slot[] }>;
};

export type FreeWindow = {
  bathId: BathId;
  date: string;
  start: string;
  startMin: number;
  endMin: number;
  durationMinutes: number;
  endKey: string;
  key: string;
};

export const SLOT_MINUTES = 30;
export const DEFAULT_MIN_BOOKING_MINUTES = 120;

const pad = (value: number) => `${value}`.padStart(2, '0');
export const timeToMinutes = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};
export const minutesToTime = (minutes: number) => {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${pad(Math.floor(normalized / 60))}:${pad(normalized % 60)}`;
};

const dayNumber = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
};
export const addDaysIso = (date: string, days: number) => new Date((dayNumber(date) + days) * 86_400_000).toISOString().slice(0, 10);
export const weekdayOf = (date: string) => new Date(dayNumber(date) * 86_400_000).getUTCDay();
export const isWeekend = (date: string) => [0, 6].includes(weekdayOf(date));

const absoluteKey = (baseDate: string, offset: number) => `${addDaysIso(baseDate, Math.floor(offset / 1440))}T${minutesToTime(offset)}`;

export function extractFreeWindows(
  baths: AvailabilityBathLike[],
  {
    now,
    minBookingMinutes = DEFAULT_MIN_BOOKING_MINUTES,
    onlyDates,
  }: { now: { date: string; minutes: number }; minBookingMinutes?: number; onlyDates?: string[] },
): FreeWindow[] {
  const result: FreeWindow[] = [];
  const allowedDates = onlyDates ? new Set(onlyDates) : null;

  for (const bath of baths) {
    if (!isBathId(bath.id) || !bath.days?.length) continue;
    const baseDate = bath.days[0].date;
    const nowOffset = (dayNumber(now.date) - dayNumber(baseDate)) * 1440 + now.minutes;
    const free = new Map<number, Slot>();
    let horizon = 0;
    bath.days.forEach((day) => {
      const dayOffset = (dayNumber(day.date) - dayNumber(baseDate)) * 1440;
      horizon = Math.max(horizon, dayOffset + 1440);
      for (const slot of day.slots ?? []) {
        if (slot.available === true && /^\d{2}:\d{2}$/.test(slot.time)) free.set(dayOffset + timeToMinutes(slot.time), slot);
      }
    });

    const offsets = [...free.keys()].sort((left, right) => left - right);
    let index = 0;
    while (index < offsets.length) {
      let last = index;
      while (last + 1 < offsets.length && offsets[last + 1] === offsets[last] + SLOT_MINUTES) last += 1;
      const run = offsets.slice(index, last + 1);
      index = last + 1;

      const startOffset = run.find((offset) => free.get(offset)?.canStartBooking === true && offset + SLOT_MINUTES > nowOffset);
      if (startOffset === undefined) continue;
      const lastFree = run[run.length - 1];
      const endOffset = lastFree + SLOT_MINUTES >= horizon ? lastFree + SLOT_MINUTES : lastFree;
      const duration = endOffset - startOffset;
      if (duration < minBookingMinutes) continue;

      const dayShift = Math.floor(startOffset / 1440);
      const date = addDaysIso(baseDate, dayShift);
      if (allowedDates && !allowedDates.has(date)) continue;
      const startMin = startOffset - dayShift * 1440;
      const start = minutesToTime(startMin);
      result.push({
        bathId: bath.id,
        date,
        start,
        startMin,
        endMin: endOffset - dayShift * 1440,
        durationMinutes: duration,
        endKey: `${bath.id}:${absoluteKey(baseDate, endOffset)}`,
        key: `${bath.id}:${date}:${start}`,
      });
    }
  }

  return result.sort((left, right) => left.date.localeCompare(right.date) || left.startMin - right.startMin || left.bathId.localeCompare(right.bathId));
}

export function isWindowStillFree(window: Pick<FreeWindow, 'bathId' | 'date' | 'startMin'>, fresh: FreeWindow[], minBookingMinutes = DEFAULT_MIN_BOOKING_MINUTES) {
  const target = dayNumber(window.date) * 1440 + window.startMin;
  return fresh.some((candidate) => {
    if (candidate.bathId !== window.bathId) return false;
    const start = dayNumber(candidate.date) * 1440 + candidate.startMin;
    const end = start + candidate.durationMinutes;
    return start <= target && end - target >= minBookingMinutes;
  });
}

export function findRecheckedWindow(original: FreeWindow, fresh: FreeWindow[]): FreeWindow | null {
  const same = fresh.find((candidate) => candidate.endKey === original.endKey);
  if (same) return same;
  const from = dayNumber(original.date) * 1440 + original.startMin;
  const to = from + original.durationMinutes;
  return fresh
    .filter((candidate) => {
      const start = dayNumber(candidate.date) * 1440 + candidate.startMin;
      return candidate.bathId === original.bathId && start >= from && start + candidate.durationMinutes <= to;
    })
    .sort((left, right) => right.durationMinutes - left.durationMinutes)[0] ?? null;
}

const WINDOW_PARAM = /^(small|big-1|big-2):(\d{4}-\d{2}-\d{2}):([01]\d|2[0-3]):([0-5]\d)$/;
export function parseWindowParam(value: string | null | undefined): { bathId: BathId; date: string; start: string; startMin: number } | null {
  const match = WINDOW_PARAM.exec(value ?? '');
  if (!match) return null;
  const start = `${match[3]}:${match[4]}`;
  return { bathId: match[1] as BathId, date: match[2], start, startMin: timeToMinutes(start) };
}

export const formatDuration = (minutes: number) => {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days) return [`${days} дн`, hours ? `${hours} ч` : ''].filter(Boolean).join(' ');
  return [hours ? `${hours} ч` : '', rest ? `${rest} мин` : ''].filter(Boolean).join(' ') || '0 мин';
};

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
export function formatDayLabel(date: string, today: string) {
  if (date === today) return 'Сегодня';
  if (date === addDaysIso(today, 1)) return 'Завтра';
  const [, month, day] = date.split('-').map(Number);
  return `${WEEKDAYS[weekdayOf(date)]}, ${day} ${MONTHS[month - 1]}`;
}

export function formatWindowEnd(window: Pick<FreeWindow, 'date' | 'endMin'>, today: string) {
  const time = minutesToTime(window.endMin);
  const days = Math.floor((window.endMin - 1) / 1440);
  if (days <= 0) return time;
  return `${formatDayLabel(addDaysIso(window.date, days), today).toLocaleLowerCase('ru-RU')} ${time}`;
}

export const formatWindowRange = (window: Pick<FreeWindow, 'date' | 'startMin' | 'endMin'>, today: string) =>
  `с ${minutesToTime(window.startMin)} до ${formatWindowEnd(window, today)}`;

export function buildBookingUrl(
  baseUrl: string,
  companyId: string,
  bath: { staffId?: number; bookingServices?: BookingService[] },
  date: string,
  time: string,
) {
  const service = bath.bookingServices?.[0];
  if (!bath.staffId || !service) return baseUrl;
  try {
    const url = new URL(baseUrl);
    const [year, month, day] = date.split('-');
    url.pathname = `/company/${companyId}/create-record/record`;
    url.searchParams.set('o', `m${bath.staffId}s${service.serviceId}d${year.slice(2)}${day}${month}${time.replace(':', '')}`);
    return url.toString();
  } catch {
    return baseUrl;
  }
}

export type WindowPrefs = {
  baths: BathId[] | 'any';
  dateFrom?: string;
  dateTo?: string;
  days: 'any' | 'weekdays' | 'weekends';
  timeFrom?: string;
  timeTo?: string;
  minDurationMinutes: number;
  mode: 'all' | 'sudden';
};

export const DEFAULT_WINDOW_PREFS: WindowPrefs = { baths: 'any', days: 'any', minDurationMinutes: DEFAULT_MIN_BOOKING_MINUTES, mode: 'all' };

const minutesInPreferredTime = (prefs: WindowPrefs, window: Pick<FreeWindow, 'startMin' | 'endMin'>) => {
  if (!prefs.timeFrom || !prefs.timeTo) return window.endMin - window.startMin;
  const from = timeToMinutes(prefs.timeFrom);
  let to = timeToMinutes(prefs.timeTo);
  if (to <= from) to += 1440;
  return Math.max(...[-1440, 0].map((shift) =>
    Math.max(0, Math.min(window.endMin, to + shift) - Math.max(window.startMin, from + shift))));
};

export function matchesWindowPrefs(prefs: WindowPrefs, window: FreeWindow, { sudden = false } = {}) {
  if (prefs.mode === 'sudden' && !sudden) return false;
  if (prefs.baths !== 'any' && !prefs.baths.includes(window.bathId)) return false;
  if (prefs.dateFrom && window.date < prefs.dateFrom) return false;
  if (prefs.dateTo && window.date > prefs.dateTo) return false;
  if (prefs.days === 'weekdays' && isWeekend(window.date)) return false;
  if (prefs.days === 'weekends' && !isWeekend(window.date)) return false;
  return minutesInPreferredTime(prefs, window) >= Math.max(SLOT_MINUTES, prefs.minDurationMinutes);
}

export function occupiedSlotKeys(baths: AvailabilityBathLike[]): string[] {
  return baths.flatMap((bath) => bath.days.flatMap((day) => (day.slots ?? [])
    .filter((slot) => slot.available === false && slot.status === 'busy')
    .map((slot) => `${bath.id}:${day.date}T${slot.time}`)));
}

export const SUDDEN_MIN_FREED_MINUTES = 60;

export function findSuddenWindows(windows: FreeWindow[], previousOccupied: Iterable<string>, minFreedMinutes = SUDDEN_MIN_FREED_MINUTES) {
  const occupied = new Set(previousOccupied);
  const sudden = new Set<string>();
  for (const window of windows) {
    let freed = 0;
    for (let offset = window.startMin; offset < window.endMin; offset += SLOT_MINUTES) {
      const key = `${window.bathId}:${addDaysIso(window.date, Math.floor(offset / 1440))}T${minutesToTime(offset)}`;
      if (occupied.has(key)) freed += SLOT_MINUTES;
    }
    if (freed >= minFreedMinutes) sudden.add(window.endKey);
  }
  return sudden;
}
