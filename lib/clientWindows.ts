import { randomUUID } from 'crypto';
import { readJson, updateJson } from './jsonStore.ts';
import { vladivostokDateTime } from './vladivostokTime.ts';
import { loadAvailability } from './yclientsAvailability.ts';
import {
  addDaysIso,
  BATH_IDS,
  BATH_NAMES,
  DEFAULT_MIN_BOOKING_MINUTES,
  DEFAULT_WINDOW_PREFS,
  extractFreeWindows,
  findSuddenWindows,
  formatDayLabel,
  formatWindowRange,
  isBathId,
  findRecheckedWindow,
  isWindowStillFree,
  matchesWindowPrefs,
  occupiedSlotKeys,
  parseWindowParam,
  type BathId,
  type FreeWindow,
} from './freeWindows.ts';
import { canReceive, isQuietTime, listSubscribers, pickWindowForSubscriber, pruneWindowMarks } from './clientSubscribers.ts';
import { deliver } from './clientNotifications.ts';

export type WindowSettings = {
  enabled: boolean;
  baths: BathId[];
  minDurationMinutes: number;
  daysAhead: number;
  onlySudden: boolean;
  quietStart: string;
  quietEnd: string;
  dailyCap: number;
};

export const DEFAULT_WINDOW_SETTINGS: WindowSettings = {
  enabled: true,
  baths: [...BATH_IDS],
  minDurationMinutes: DEFAULT_MIN_BOOKING_MINUTES,
  daysAhead: 7,
  onlySudden: false,
  quietStart: '23:00',
  quietEnd: '09:00',
  dailyCap: 3,
};

export class WindowSettingsError extends Error {}

const SETTINGS_FILE = 'client-app-settings.json';
const SNAPSHOT_FILE = 'client-window-snapshot.json';
const SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

type Snapshot = { at: string; occupied: string[]; sudden: Record<string, string> };

export async function getWindowSettings(): Promise<WindowSettings> {
  const stored = await readJson<Partial<WindowSettings>>(SETTINGS_FILE, {});
  return { ...DEFAULT_WINDOW_SETTINGS, ...(stored && typeof stored === 'object' ? stored : {}) };
}

export function sanitizeWindowSettings(input: unknown): WindowSettings {
  if (!input || typeof input !== 'object') throw new WindowSettingsError('Некорректные настройки.');
  const source = input as Record<string, unknown>;
  const int = (value: unknown, min: number, max: number, label: string) => {
    const number = Number(value);
    if (!Number.isInteger(number) || number < min || number > max) throw new WindowSettingsError(`${label}: от ${min} до ${max}.`);
    return number;
  };
  if (!Array.isArray(source.baths) || !source.baths.every(isBathId)) throw new WindowSettingsError('Некорректный список бань.');
  if (typeof source.quietStart !== 'string' || !TIME.test(source.quietStart) || typeof source.quietEnd !== 'string' || !TIME.test(source.quietEnd)) {
    throw new WindowSettingsError('Тихие часы — в формате ЧЧ:ММ.');
  }
  const minDurationMinutes = int(source.minDurationMinutes, 120, 720, 'Минимальная длительность, мин');
  if (minDurationMinutes % 30 !== 0) throw new WindowSettingsError('Минимальная длительность — кратно 30 минутам.');
  return {
    enabled: source.enabled === true,
    baths: BATH_IDS.filter((id) => (source.baths as string[]).includes(id)),
    minDurationMinutes,
    daysAhead: int(source.daysAhead, 1, 14, 'Дней вперёд'),
    onlySudden: source.onlySudden === true,
    quietStart: source.quietStart,
    quietEnd: source.quietEnd,
    dailyCap: int(source.dailyCap, 1, 10, 'Не больше уведомлений в сутки'),
  };
}

export async function saveWindowSettings(input: unknown): Promise<WindowSettings> {
  const settings = sanitizeWindowSettings(input);
  await updateJson<Partial<WindowSettings>>(SETTINGS_FILE, {}, (file) => { Object.assign(file, settings); });
  return settings;
}

export async function loadCurrentWindows(settings: WindowSettings) {
  const now = vladivostokDateTime();
  const result = await loadAvailability(now.date, settings.daysAhead + 1);
  if (!result) throw new Error('Availability is not configured');
  const dates = Array.from({ length: settings.daysAhead }, (_, index) => addDaysIso(now.date, index));
  const enabled = new Set<string>(settings.baths);
  const windows = extractFreeWindows(result.baths, { now, onlyDates: dates })
    .filter((window) => enabled.has(window.bathId) && window.durationMinutes >= settings.minDurationMinutes);
  return { now, windows, baths: result.baths.filter((bath) => enabled.has(bath.id)) };
}

async function recheck(window: FreeWindow) {
  try {
    const now = vladivostokDateTime();
    const fresh = await loadAvailability(window.date, 3);
    if (!fresh) return null;
    return findRecheckedWindow(window, extractFreeWindows(fresh.baths, { now }));
  } catch {
    return null;
  }
}

const windowText = (window: FreeWindow, today: string, sudden: boolean) => ({
  title: sudden ? 'Освободилось время в «Баня Море»' : 'Свободное время в «Баня Море»',
  body: `${BATH_NAMES[window.bathId]} · ${formatDayLabel(window.date, today)}, ${formatWindowRange(window, today)} · Доступно для бронирования`,
});

const deepLink = (window: FreeWindow) => `/app?window=${window.key}`;

const state = globalThis as typeof globalThis & { __banyaClientWindowsPrunedAt?: number };

export async function runWindowJob() {
  const settings = await getWindowSettings();
  const subscribers = (await listSubscribers()).filter((subscriber) => canReceive(subscriber, 'windows'));
  if (!settings.enabled || settings.baths.length === 0 || subscribers.length === 0) {
    if ((await readJson<Partial<Snapshot>>(SNAPSHOT_FILE, {})).at) {
      await updateJson<Partial<Snapshot>>(SNAPSHOT_FILE, {}, (file) => { for (const key of Object.keys(file)) delete file[key as keyof Snapshot]; });
    }
    return;
  }

  let current: Awaited<ReturnType<typeof loadCurrentWindows>>;
  try {
    current = await loadCurrentWindows(settings);
  } catch {
    console.error('[client-windows] YCLIENTS is unavailable, skipped.');
    return;
  }
  const { now, windows, baths } = current;

  const sudden = await updateJson<Partial<Snapshot>, Set<string>>(SNAPSHOT_FILE, {}, (file) => {
    const fresh = typeof file.at === 'string' && Date.parse(file.at) > Date.now() - SNAPSHOT_MAX_AGE_MS;
    const present = new Set(windows.map((window) => window.endKey));
    const kept = Object.fromEntries(Object.entries(fresh ? file.sudden ?? {} : {}).filter(([key]) => present.has(key)));
    const detected = fresh ? findSuddenWindows(windows, file.occupied ?? []) : new Set<string>();
    for (const key of detected) kept[key] ??= new Date().toISOString();
    file.at = new Date().toISOString();
    file.occupied = occupiedSlotKeys(baths);
    file.sudden = kept;
    return new Set(Object.keys(kept));
  });

  if (Date.now() - (state.__banyaClientWindowsPrunedAt ?? 0) > 60 * 60 * 1000) {
    state.__banyaClientWindowsPrunedAt = Date.now();
    await pruneWindowMarks(now.date);
  }
  if (isQuietTime(now.minutes, settings.quietStart, settings.quietEnd)) return;

  const groups = new Map<string, { window: FreeWindow; recipients: typeof subscribers }>();
  for (const subscriber of subscribers) {
    const window = pickWindowForSubscriber(subscriber, windows, sudden, {
      nowMs: Date.now(),
      dailyCap: settings.dailyCap,
      onlySudden: settings.onlySudden,
    });
    if (!window) continue;
    const group = groups.get(window.endKey) ?? { window, recipients: [] };
    group.recipients.push(subscriber);
    groups.set(window.endKey, group);
  }

  for (const group of groups.values()) {
    const window = await recheck(group.window);
    if (!window || window.durationMinutes < settings.minDurationMinutes) continue;
    const isSudden = sudden.has(group.window.endKey) || sudden.has(window.endKey);
    const recipients = group.recipients.filter((subscriber) => !subscriber.windowNotified?.[window.endKey]
      && matchesWindowPrefs(subscriber.windowPrefs ?? DEFAULT_WINDOW_PREFS, window, { sudden: isSudden }));
    if (!recipients.length) continue;
    await deliver({
      nid: randomUUID(),
      ...windowText(window, now.date, isSudden),
      url: deepLink(window),
      tag: `window-${window.endKey}`,
      category: 'windows',
      source: 'auto',
      recipients,
      meta: { window: window.key, sudden: isSudden },
      windowEndKey: window.endKey,
      countsTowardCap: true,
    });
  }
}

export async function sendWindowManually(key: string) {
  const parsed = parseWindowParam(key);
  if (!parsed) return { ok: false as const, message: 'Некорректное окно.' };
  const now = vladivostokDateTime();
  const fresh = await loadAvailability(parsed.date, 2);
  const window = fresh ? extractFreeWindows(fresh.baths, { now, onlyDates: [parsed.date] }).find((item) => isWindowStillFree(parsed, [item])) : undefined;
  if (!window) return { ok: false as const, message: 'Это окно уже занято или прошло.' };

  const recipients = (await listSubscribers()).filter((subscriber) => canReceive(subscriber, 'windows')
    && !subscriber.windowNotified?.[window.endKey]
    && matchesWindowPrefs({ ...subscriber.windowPrefs, mode: 'all' }, window));
  const result = await deliver({
    nid: randomUUID(),
    ...windowText(window, now.date, false),
    url: deepLink(window),
    tag: `window-${window.endKey}`,
    category: 'windows',
    source: 'manual',
    recipients,
    meta: { window: window.key },
    windowEndKey: window.endKey,
    countsTowardCap: false,
  });
  return { ok: true as const, recipients: recipients.length, ...result };
}
