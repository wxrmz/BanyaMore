import { recordWorkAction, type WorkEvent } from './workEvents.ts';
import { readJson, updateJson } from './jsonStore.ts';
import { duration } from './cleaningCountdown.ts';
import {
  bookingEndMs,
  clock,
  recordStartMs,
  workerBaths,
  type BathInfo,
  type LiveRecord,
  type WorkWindow,
} from './workerRecords.ts';

const MINUTE = 60_000;
const SETTINGS_FILE = 'cleaning-settings.json';
const STATUS_FILE = 'cleaning-status.json';
const KEEP_MS = 3 * 24 * 60 * MINUTE;
const STALE_MS = 30 * MINUTE;
export const PROBLEM_MAX_LENGTH = 300;
export const DEFAULT_CLEANING_MINUTES = 30;

export type CleaningSettings = {
  durations: Record<string, number>;
};

export const DEFAULT_CLEANING_SETTINGS: CleaningSettings = { durations: {} };

const boundedInt = (value: unknown, min: number, max: number): number | null => {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
};

export function parseCleaningSettings(input: unknown): CleaningSettings | string {
  if (!input || typeof input !== 'object') return 'Некорректные настройки.';
  const value = input as Record<string, unknown>;
  const durations: Record<string, number> = {};
  const raw = value.durations && typeof value.durations === 'object' ? value.durations as Record<string, unknown> : {};
  for (const bath of workerBaths()) {
    if (raw[bath.id] === undefined) continue;
    const minutes = boundedInt(raw[bath.id], 5, 240);
    if (minutes === null) return `${bath.title}: уборка от 5 до 240 минут.`;
    durations[bath.id] = minutes;
  }
  return { durations };
}

export async function getCleaningSettings(): Promise<CleaningSettings> {
  const parsed = parseCleaningSettings(await readJson<unknown>(SETTINGS_FILE, DEFAULT_CLEANING_SETTINGS));
  return typeof parsed === 'string' ? structuredClone(DEFAULT_CLEANING_SETTINGS) : parsed;
}

export async function saveCleaningSettings(settings: CleaningSettings): Promise<void> {
  await updateJson<CleaningSettings>(SETTINGS_FILE, DEFAULT_CLEANING_SETTINGS, (file) => {
    file.durations = settings.durations;
    delete (file as Record<string, unknown>).preNotifyMinutes;
    delete (file as Record<string, unknown>).overdueGraceMinutes;
  });
}

export const cleaningMinutesFor = (settings: CleaningSettings, bathId: string) =>
  settings.durations[bathId] ?? DEFAULT_CLEANING_MINUTES;

export type CleaningTask = {
  id: string;
  recordId: number;
  bathId: string;
  bathTitle: string;
  bookingEnd: number;
  nextStart: number | null;
  availableMinutes: number | null;
  requiredMinutes: number;
  urgent: boolean;
};

export function computeCleaningTasks(
  records: LiveRecord[],
  settings: CleaningSettings,
  window: Pick<WorkWindow, 'from' | 'to'>,
  baths: BathInfo[] = workerBaths(),
): CleaningTask[] {
  const tasks: CleaningTask[] = [];
  for (const bath of baths) {
    const bookings = records
      .filter((record) => !record.deleted && record.attendance !== -1 && Number(record.staff_id) === bath.staffId)
      .map((record) => ({ record, start: recordStartMs(record), end: bookingEndMs(record), seance: Math.max(0, Number(record.seance_length) || 0) * 1000 }))
      .filter((item): item is { record: LiveRecord; start: number; end: number; seance: number } => item.start !== null && item.end !== null)
      .sort((left, right) => left.start - right.start);

    bookings.forEach((booking, index) => {
      if (booking.end < window.from || booking.end >= window.to || !booking.record.id) return;
      const following = bookings[index + 1] ?? null;
      const clientId = booking.record.client?.id;
      if (following && clientId && following.record.client?.id === clientId && following.start <= booking.start + booking.seance) return;
      const next = following && following.start < window.to ? following : null;
      const requiredMinutes = cleaningMinutesFor(settings, bath.id);
      const availableMinutes = next ? Math.max(0, Math.round((next.start - booking.end) / MINUTE)) : null;
      tasks.push({
        id: `${bath.id}-${booking.record.id}`,
        recordId: booking.record.id,
        bathId: bath.id,
        bathTitle: bath.title,
        bookingEnd: booking.end,
        nextStart: next?.start ?? null,
        availableMinutes,
        requiredMinutes,
        urgent: availableMinutes !== null && availableMinutes < requiredMinutes,
      });
    });
  }
  return tasks.sort((left, right) => left.bookingEnd - right.bookingEnd);
}

export type CleaningStatus = 'waiting' | 'in_progress' | 'done' | 'problem';

export type CleaningEntry = {
  bathId: string;
  bathTitle: string;
  bookingEnd: number;
  nextStart: number | null;
  status: CleaningStatus;
  problem?: string;
  updatedBy?: string;
  updatedAt?: number;
  startedAt?: number;
  previousEnd?: number;
  timeChangedAt?: number;
};

export type CleaningHistoryEntry = { id: string; bathId: string; bathTitle: string; bookingEnd: number; status: CleaningStatus | 'cancelled'; events: WorkEvent[]; cancelledAt?: string };
export type CleaningStore = { syncedAt?: number; tasks: Record<string, CleaningEntry>; history?: Record<string, CleaningHistoryEntry> };

export async function listCleaningHistory(bath?: string) {
  const store = await readCleaningStore();
  return Object.values(store.history ?? {})
    .filter((entry) => !bath || entry.bathId === bath)
    .sort((a, b) => (b.cancelledAt ?? b.events.at(-1)?.at ?? '').localeCompare(a.cancelledAt ?? a.events.at(-1)?.at ?? ''));
}

export function reconcileCleaning(
  store: CleaningStore,
  tasks: CleaningTask[],
  window: Pick<WorkWindow, 'from' | 'to'>,
  now: number,
): string[] {
  if (!store.tasks || typeof store.tasks !== 'object') store.tasks = {};
  const changed: string[] = [];
  const seen = new Set<string>();
  for (const task of tasks) {
    seen.add(task.id);
    const entry = store.tasks[task.id];
    if (!entry) {
      store.tasks[task.id] = {
        bathId: task.bathId,
        bathTitle: task.bathTitle,
        bookingEnd: task.bookingEnd,
        nextStart: task.nextStart,
        status: 'waiting',
      };
      continue;
    }
    if (entry.bookingEnd !== task.bookingEnd) {
      entry.previousEnd = entry.bookingEnd;
      entry.timeChangedAt = now;
      changed.push(task.id);
    } else if (entry.nextStart !== task.nextStart
      && (entry.nextStart === null || task.nextStart === null || Math.abs(entry.nextStart - task.nextStart) >= 5 * MINUTE)) {
      changed.push(`next:${task.id}`);
    }
    Object.assign(entry, { bathId: task.bathId, bathTitle: task.bathTitle, bookingEnd: task.bookingEnd, nextStart: task.nextStart });
  }
  for (const [id, entry] of Object.entries(store.tasks)) {
    const inWindow = entry.bookingEnd >= window.from && entry.bookingEnd < window.to;
    if ((inWindow && !seen.has(id)) || entry.bookingEnd < now - KEEP_MS) delete store.tasks[id];
  }
  store.syncedAt = now;
  return changed;
}

export const formatMinutes = (minutes: number) => {
  if (minutes < 120) return `${minutes} минут`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} ч${rest ? ` ${rest} мин` : ''}`;
};

export const availableLabel = (availableMinutes: number | null) =>
  availableMinutes === null ? 'Не ограничено' : duration(availableMinutes);

export const CLEANING_STATUS_LABELS: Record<CleaningStatus, string> = {
  waiting: 'ожидает уборки',
  in_progress: 'идёт уборка',
  done: 'убрано',
  problem: 'проблема',
};

export type CleaningTaskDto = {
  id: string;
  bathId: string;
  bathTitle: string;
  bookingEnd: string;
  bookingEndClock: string;
  nextStart: string | null;
  nextStartClock: string | null;
  availableMinutes: number | null;
  availableLabel: string;
  requiredMinutes: number;
  urgent: boolean;
  overdue: boolean;
  released: boolean;
  status: CleaningStatus;
  statusLabel: string;
  problem: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  previousEndClock: string | null;
  started: boolean;
  event?: WorkEvent | null;
};

export function toCleaningDto(id: string, entry: CleaningEntry, settings: CleaningSettings, now: number): CleaningTaskDto {
  const requiredMinutes = cleaningMinutesFor(settings, entry.bathId);
  const availableMinutes = entry.nextStart === null ? null : Math.max(0, Math.round((entry.nextStart - entry.bookingEnd) / MINUTE));
  const recentlyChanged = entry.timeChangedAt !== undefined && entry.previousEnd !== undefined && now - entry.timeChangedAt < 60 * MINUTE;
  return {
    id,
    bathId: entry.bathId,
    bathTitle: entry.bathTitle,
    bookingEnd: new Date(entry.bookingEnd).toISOString(),
    bookingEndClock: clock(entry.bookingEnd),
    nextStart: entry.nextStart === null ? null : new Date(entry.nextStart).toISOString(),
    nextStartClock: entry.nextStart === null ? null : clock(entry.nextStart),
    availableMinutes,
    availableLabel: availableLabel(availableMinutes),
    requiredMinutes,
    urgent: availableMinutes !== null && availableMinutes < requiredMinutes,
    overdue: false,
    released: now >= entry.bookingEnd,
    status: entry.status,
    statusLabel: CLEANING_STATUS_LABELS[entry.status],
    problem: entry.status === 'problem' ? entry.problem ?? null : null,
    updatedBy: entry.updatedBy ?? null,
    updatedAt: entry.updatedAt ? new Date(entry.updatedAt).toISOString() : null,
    previousEndClock: recentlyChanged && entry.previousEnd !== undefined ? clock(entry.previousEnd) : null,
    started: entry.startedAt !== undefined,
  };
}

export const readCleaningStore = () => readJson<CleaningStore>(STATUS_FILE, { tasks: {} });
export const updateCleaningStore = <R>(mutate: (store: CleaningStore) => R | Promise<R>) =>
  updateJson<CleaningStore, R>(STATUS_FILE, { tasks: {} }, (store) => {
    if (!store.tasks || typeof store.tasks !== 'object') store.tasks = {};
    return mutate(store);
  });

export async function listCleaningTasks(window: Pick<WorkWindow, 'from' | 'to'>, now = Date.now()) {
  const [store, settings] = await Promise.all([readCleaningStore(), getCleaningSettings()]);
  const tasks = Object.entries(store.tasks ?? {})
    .filter(([, entry]) => entry.bookingEnd >= window.from && entry.bookingEnd < window.to)
    .filter(([, entry]) => entry.status === 'problem' || entry.nextStart === null || now < entry.nextStart + 60 * MINUTE)
    .sort(([, left], [, right]) => left.bookingEnd - right.bookingEnd)
    .map(([id, entry]) => toCleaningDto(id, entry, settings, now));
  return { tasks, syncedAt: store.syncedAt ? new Date(store.syncedAt).toISOString() : null };
}

export const CLEANING_ACTIONS = ['problem'] as const;
export type CleaningAction = typeof CLEANING_ACTIONS[number];
export const isCleaningTaskId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9-]{1,40}-\d{1,15}$/.test(value);

export async function applyCleaningAction(
  taskId: string,
  action: CleaningAction,
  problemText: string,
  who: string,
  now = Date.now(),
): Promise<CleaningTaskDto | null> {
  const settings = await getCleaningSettings();
  return updateCleaningStore((store) => {
    const entry = store.tasks[taskId];
    if (!entry) return null;
    store.history ??= {};
    const history = store.history[taskId] ?? {
      id: taskId, bathId: entry.bathId, bathTitle: entry.bathTitle, bookingEnd: entry.bookingEnd, status: entry.status, events: [],
    };
    const event = recordWorkAction(history.events, action, who, now, problemText);
    if (event) {
      if (entry.status !== 'done') entry.status = 'problem';
      entry.problem = event.text;
      entry.updatedBy = event.by;
      entry.updatedAt = now;
      history.status = entry.status;
      history.bookingEnd = entry.bookingEnd;
      store.history[taskId] = history;
    }
    return { ...toCleaningDto(taskId, entry, settings, now), event };
  });
}

export function cleaningForRole<T extends { problem?: string | null; updatedBy?: string | null; events?: WorkEvent[] }>(items: T[], role: string | undefined): T[] {
  if (role !== 'worker') return items;
  return items.map((item) => ({
    ...item,
    ...('problem' in item ? { problem: null, updatedBy: null } : {}),
    ...(item.events ? { events: item.events.map(({ text: _text, ...event }) => event) } : {}),
  }));
}

export type WorkerNotice = {
  dedupeKey: string;
  title: string;
  body: string;
  tag: string;
  urgency: 'normal' | 'high';
};

export function cleaningNotifications(
  tasks: Array<[string, CleaningEntry]>,
  changedIds: Set<string>,
  settings: CleaningSettings,
  now: number,
): WorkerNotice[] {
  const notices: WorkerNotice[] = [];
  for (const [id, entry] of tasks) {
    if (entry.status === 'done') continue;
    const end = entry.bookingEnd;
    const next = entry.nextStart;
    const required = cleaningMinutesFor(settings, entry.bathId);
    const available = next === null ? null : Math.max(0, Math.round((next - end) / MINUTE));
    const slot = next === null
      ? `Следующее бронирование: нет. Уборка: ${formatMinutes(required)}.`
      : `Следующее бронирование: ${clock(next)}. Время для уборки: ${formatMinutes(available as number)}.`;
    const push = (kind: string, title: string, body: string, urgency: WorkerNotice['urgency'], keySuffix = '') =>
      notices.push({ dedupeKey: `cleaning:${kind}:${id}:${end}${keySuffix}`, title: `${title} — ${entry.bathTitle}`, body, tag: `cleaning-${id}`, urgency });

    if (changedIds.has(id) && entry.previousEnd !== undefined && now < end + STALE_MS) {
      push('changed', 'Время уборки изменилось', `Окончание бронирования: ${clock(entry.previousEnd)} → ${clock(end)}. ${slot}`, 'normal');
    }
    if (changedIds.has(`next:${id}`) && now < (next ?? end + STALE_MS)) {
      push('next', 'Время уборки изменилось', `Окончание бронирования: ${clock(end)}. ${slot}`, 'normal', `:${next}`);
    }
    if (available !== null && available < required && now < end + required * MINUTE) {
      push('urgent', 'Срочная уборка', `Окончание бронирования: ${clock(end)}. На уборку только ${available} мин (нужно ${required}). ${slot}`, 'high', `:${next}`);
    }
    if (now >= end - 30 * MINUTE && now < end - 15 * MINUTE) {
      push('pre30', 'Уборка через 30 минут', `Бронирование заканчивается в ${clock(end)}. ${slot}`, 'normal');
    } else if (now >= end - 15 * MINUTE && now < end) {
      push('pre15', 'Уборка через 15 минут', `Бронирование заканчивается в ${clock(end)}. ${slot}`, 'normal');
    }
    if (entry.status === 'waiting' && now >= end && now < end + STALE_MS) {
      push('release', 'Баня освободилась', `Можно начинать уборку. ${slot}`, 'high');
    }
  }
  return notices;
}
