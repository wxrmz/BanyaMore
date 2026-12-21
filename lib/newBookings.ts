import { shiftIsoDate } from './adminDateRange.ts';
import { readJson, updateJson } from './jsonStore.ts';
import { bathDefinitions } from './yclientsConfig.ts';
import { isScheduled, timing } from './yclientsJournal.ts';
import type { RawRecord } from './yclientsReports.ts';
import { clock, localDate, workWindow } from './workerRecords.ts';

const DAY = 86_400_000;
const KNOWN_FILE = 'schedule-known.json';
const SEEN_FILE = 'schedule-seen.json';
const MAX_SEEN = 500;
const MAX_VIEWER_KEY = 200;
const HORIZON_DAYS = 59;

export type KnownStore = { baseline: boolean; ids: Record<string, number> };
export type FreshBooking = { recordId: number; bathTitle: string; start: number; end: number };

export const readKnownBookings = () => readJson<KnownStore>(KNOWN_FILE, { baseline: false, ids: {} });
export const updateKnownBookings = <R>(mutate: (store: KnownStore) => R | Promise<R>) =>
  updateJson<KnownStore, R>(KNOWN_FILE, { baseline: false, ids: {} }, mutate);

export function detectNewBookings(known: KnownStore, records: RawRecord[], now: number): { store: KnownStore; fresh: FreshBooking[] } {
  const baseline = !known?.baseline;
  const ids: Record<string, number> = { ...(known?.ids ?? {}) };
  const from = workWindow(now).from;
  const horizon = from + HORIZON_DAYS * DAY;
  const present = new Set<string>();
  const fresh: FreshBooking[] = [];
  for (const record of records) {
    const bath = bathDefinitions.find((item) => item.staffId === Number(record.staff_id));
    const time = timing(record);
    const id = Number(record.id);
    if (!bath || !time || !Number.isSafeInteger(id) || id <= 0 || !isScheduled(record) || time.start < from) continue;
    present.add(String(id));
    if (ids[id] !== undefined) continue;
    const silent = baseline || time.start >= horizon;
    ids[id] = silent ? 0 : now;
    if (!silent) fresh.push({ recordId: id, bathTitle: bath.title, start: time.start, end: time.end });
  }
  for (const [id, seen] of Object.entries(ids)) if (!present.has(id) && now - seen > 3 * DAY) delete ids[id];
  return { store: { baseline: true, ids }, fresh };
}

export function bookingNotice(booking: FreshBooking, now: number) {
  const today = workWindow(now).workDate;
  const day = workWindow(booking.start).workDate === shiftIsoDate(today, 1) ? 'tomorrow' : 'today';
  const date = localDate(booking.start).split('-').reverse().slice(0, 2).join('.');
  return {
    title: `Новая бронь · ${booking.bathTitle}`,
    body: `${date} ${clock(booking.start)}–${clock(booking.end)} (Владивосток)`,
    url: `/worker?tab=schedule&day=${day}`,
  };
}

export async function markSeen(viewerKey: string, ids: number[]): Promise<number[]> {
  if (!viewerKey || viewerKey.length > MAX_VIEWER_KEY || !ids.length) return [];
  return updateJson<Record<string, number[]>, number[]>(SEEN_FILE, {}, (store) => {
    const seen = Array.isArray(store[viewerKey]) ? store[viewerKey] : [];
    const known = new Set(seen);
    const unseen = [...new Set(ids)].filter((id) => !known.has(id));
    if (unseen.length) store[viewerKey] = [...seen, ...unseen].slice(-MAX_SEEN);
    return unseen;
  });
}
