import { recordWorkAction, type WorkAction, type WorkEvent } from './workEvents.ts';
import { readJson, updateJson } from './jsonStore.ts';
import { BANYA_MORE_FINANCE_SOLD_ITEM_ENTRIES } from './yclientsFinanceConfig.ts';
import { clock, localDate, parseYclientsTime, recordStartMs, workerBaths, workWindow, type LiveRecord, type WorkWindow } from './workerRecords.ts';
import type { WorkerNotice } from './cleaning.ts';

const MINUTE = 60_000;
const SNAPSHOT_FILE = 'kitchen-snapshots.json';
const FEED_FILE = 'kitchen-orders.json';
const FEED_MAX = 2_000;
const FEED_KEEP_MS = 14 * 24 * 60 * MINUTE;
const SNAPSHOT_KEEP_MS = 3 * 24 * 60 * MINUTE;
export const SEED_SILENT_AFTER_MS = 10 * MINUTE;
const COMMENT_MAX = 300;

const kitchenIds = (kind: 'service' | 'good') => new Set(
  BANYA_MORE_FINANCE_SOLD_ITEM_ENTRIES
    .filter(([key, row]) => row === 'revenue.kitchen' && key.startsWith(`${kind}:`))
    .map(([key]) => Number(key.split(':')[1])),
);
const KITCHEN_SERVICE_IDS = kitchenIds('service');
const KITCHEN_GOOD_IDS = kitchenIds('good');

export type KitchenItem = { key: string; name: string; qty: number; weight?: string };

export function parseDishTitle(title: string): { name: string; weight?: string } {
  const clean = title.replace(/\s+/g, ' ').trim();
  const match = clean.match(/(\d+(?:[.,]\d+)?)\s*(кг|гр|г|мл|л)\.?(?![a-zа-яё])/i);
  if (!match || match.index === undefined) return { name: clean };
  const unit = match[2].toLowerCase() === 'гр' ? 'г' : match[2].toLowerCase();
  const name = `${clean.slice(0, match.index)} ${clean.slice(match.index + match[0].length)}`
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.\-–—]+|[\s,\-–—(]+$/g, '')
    .trim();
  return { name: name || clean, weight: `${match[1]} ${unit}` };
}

export function kitchenItemsOf(record: LiveRecord): KitchenItem[] {
  if (record.deleted) return [];
  const items = new Map<string, KitchenItem>();
  const add = (key: string, title: string | undefined, qty: number) => {
    if (!(qty > 0)) return;
    const existing = items.get(key);
    if (existing) {
      existing.qty += qty;
      return;
    }
    const parsed = parseDishTitle(title?.trim() || 'Блюдо');
    items.set(key, { key, name: parsed.name.slice(0, 120), qty, ...(parsed.weight ? { weight: parsed.weight } : {}) });
  };
  for (const service of record.services ?? []) {
    const id = Number(service.id);
    if (service.is_kitchen || KITCHEN_SERVICE_IDS.has(id)) add(`s:${id}`, service.title, Math.max(0, Number(service.amount) || 1));
  }
  for (const good of record.goods_transactions ?? []) {
    const id = Number(good.good_id);
    if (!good.deleted && KITCHEN_GOOD_IDS.has(id)) add(`g:${id}`, good.title, Math.abs(Number(good.amount) || 0));
  }
  return [...items.values()].sort((left, right) => left.key.localeCompare(right.key));
}

export const safeComment = (value: unknown) =>
  typeof value === 'string'
    ? value
      .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '…')
      .replace(/\+?\d[\d\s()\-]{8,}\d/g, '…')
      .replace(/\d[\d\s.,]*\s?(?:₽|руб[а-яё]*\.?|р\.?(?![а-яё]))/gi, '…')
      .replace(/\s+/g, ' ').trim().slice(0, COMMENT_MAX)
    : '';

export type KitchenSnapshot = {
  bathTitle: string;
  startMs: number;
  items: KitchenItem[];
  version: number;
  updatedAt: number;
  comment?: string;
};
export type KitchenSnapshots = { records: Record<string, KitchenSnapshot> };

export type KitchenChange = { name: string; weight?: string; before: number; after: number };
export type KitchenEvent = {
  id: string;
  kind: 'new' | 'changed' | 'cancelled' | 'moved';
  recordId: number;
  bathTitle: string;
  movedFrom?: string;
  movedTo?: string;
  at: number;
  items: KitchenItem[];
  changes?: KitchenChange[];
  comment?: string;
  readyAt?: number;
  silent: boolean;
};
export type KitchenFeed = { events: KitchenEvent[]; actions?: Record<string, WorkEvent[]>; archive?: Record<string, KitchenEvent> };

const signature = (items: KitchenItem[]) => items.map((item) => `${item.key}x${item.qty}`).join(',');

const bathTitleOf = (record: LiveRecord) =>
  workerBaths().find((bath) => bath.staffId === Number(record.staff_id))?.title
  ?? (record.staff?.name?.trim().slice(0, 60) || 'Без бани');

function changesBetween(before: KitchenItem[], after: KitchenItem[]): KitchenChange[] {
  const keys = new Set([...before, ...after].map((item) => item.key));
  const result: KitchenChange[] = [];
  for (const key of keys) {
    const old = before.find((item) => item.key === key);
    const cur = after.find((item) => item.key === key);
    if ((old?.qty ?? 0) === (cur?.qty ?? 0)) continue;
    const ref = (cur ?? old) as KitchenItem;
    result.push({ name: ref.name, ...(ref.weight ? { weight: ref.weight } : {}), before: old?.qty ?? 0, after: cur?.qty ?? 0 });
  }
  return result;
}

export function diffKitchen(
  snapshots: KitchenSnapshots,
  records: LiveRecord[],
  window: Pick<WorkWindow, 'scopeStart' | 'to'>,
  now: number,
  options: { firstRun?: boolean } = {},
): KitchenEvent[] {
  if (!snapshots.records || typeof snapshots.records !== 'object') snapshots.records = {};
  const inScope = (start: number | null): start is number => start !== null && start >= window.scopeStart && start < window.to;
  const events: KitchenEvent[] = [];
  const seen = new Set<string>();
  const fetched = new Map(records.map((record) => [String(Number(record.id)), record]));

  const emit = (recordId: number, snapshot: KitchenSnapshot, event: Omit<KitchenEvent, 'id' | 'recordId'>) => {
    snapshot.version += 1;
    events.push({ id: `${recordId}-v${snapshot.version}`, recordId, readyAt: snapshot.startMs, ...event });
  };

  for (const record of records) {
    const recordId = Number(record.id);
    const start = recordStartMs(record);
    if (!recordId || !inScope(start)) continue;
    const key = String(recordId);
    seen.add(key);
    const items = kitchenItemsOf(record);
    const bathTitle = bathTitleOf(record);
    const previous = snapshots.records[key];
    const changedAt = parseYclientsTime(record.last_change_date);
    const at = changedAt !== null && changedAt <= now && localDate(changedAt) === localDate(now)
      && (!previous || changedAt > previous.updatedAt) ? changedAt : now;
    const silent = Boolean(options.firstRun) && (changedAt ?? 0) < now - SEED_SILENT_AFTER_MS;
    const comment = safeComment(record.kitchen_comment ?? record.comment);
    const extra = { ...(comment ? { comment } : {}), readyAt: start };

    const snapshot = previous ?? { bathTitle, startMs: start, items: [], version: 0, updatedAt: now };
    if (!previous && !items.length) continue;
    snapshots.records[key] = snapshot;

    if (!snapshot.items.length && items.length) {
      emit(recordId, snapshot, { kind: 'new', bathTitle, at, items, silent, ...extra });
    } else if (snapshot.items.length && !items.length) {
      emit(recordId, snapshot, { kind: 'cancelled', bathTitle, at: now, items: snapshot.items, silent, ...extra });
    } else if (items.length && (signature(items) !== signature(snapshot.items) || snapshot.bathTitle !== bathTitle || (snapshot.comment ?? '') !== comment || snapshot.startMs !== start)) {
      emit(recordId, snapshot, {
        kind: 'changed',
        bathTitle,
        ...(snapshot.bathTitle !== bathTitle ? { movedFrom: snapshot.bathTitle } : {}),
        at,
        items,
        changes: changesBetween(snapshot.items, items),
        silent,
        ...extra,
      });
    } else {
      continue;
    }
    Object.assign(snapshot, { bathTitle, startMs: start, items, updatedAt: now, comment });
  }

  for (const [key, snapshot] of Object.entries(snapshots.records)) {
    if (!seen.has(key) && inScope(snapshot.startMs) && snapshot.items.length) {
      const moved = fetched.get(key);
      const movedStart = moved ? recordStartMs(moved) : null;
      const movedItems = moved ? kitchenItemsOf(moved) : [];
      const silent = Boolean(options.firstRun);
      if (movedStart !== null && movedItems.length) {
        const date = localDate(movedStart);
        const movedTo = `${date.slice(8, 10)}.${date.slice(5, 7)} в ${clock(movedStart)}`;
        emit(Number(key), snapshot, { kind: 'moved', bathTitle: bathTitleOf(moved as LiveRecord), movedTo, at: now, readyAt: movedStart, items: movedItems, silent });
      } else {
        emit(Number(key), snapshot, { kind: 'cancelled', bathTitle: snapshot.bathTitle, at: now, items: snapshot.items, silent });
      }
      snapshot.items = [];
      snapshot.updatedAt = now;
    }
    if (snapshot.startMs < now - SNAPSHOT_KEEP_MS) delete snapshots.records[key];
  }
  return events;
}

const itemLine = (item: Pick<KitchenItem, 'name' | 'qty' | 'weight'>) =>
  `${item.name}${item.weight ? ` (${item.weight})` : ''} — ${item.qty} шт.`;

export const KITCHEN_TITLES: Record<KitchenEvent['kind'], string> = {
  new: 'НОВЫЙ ЗАКАЗ',
  changed: 'ЗАКАЗ ИЗМЕНЁН',
  cancelled: 'ЗАКАЗ ОТМЕНЁН',
  moved: 'ЗАКАЗ ПЕРЕНЕСЁН',
};

export function kitchenNotice(event: KitchenEvent): WorkerNotice {
  const lines = [`Время заказа: ${clock(event.at)}`];
  if (event.movedFrom) lines.push(`Перенесён из: ${event.movedFrom}`);
  if (event.movedTo) lines.push(`Перенесён на: ${event.movedTo}`);
  if (event.kind === 'changed' && event.changes?.length) {
    lines.push(...event.changes.map((change) => `${change.name}${change.weight ? ` (${change.weight})` : ''}: ${change.before} → ${change.after} шт.`));
    lines.push('Сейчас в заказе:');
  }
  lines.push(...event.items.map(itemLine));
  if (event.comment && event.kind !== 'cancelled' && event.kind !== 'moved') lines.push(`Комментарий: ${event.comment}`);
  return {
    dedupeKey: `kitchen:${event.id}`,
    title: `${KITCHEN_TITLES[event.kind]} — ${event.bathTitle.toLocaleUpperCase('ru-RU')}`,
    body: lines.join('\n'),
    tag: `kitchen-${event.id}`,
    urgency: 'high',
  };
}

export type KitchenEventDto = {
  id: string;
  kind: KitchenEvent['kind'];
  title: string;
  bathTitle: string;
  movedFrom: string | null;
  movedTo: string | null;
  at: string;
  time: string;
  date: string;
  items: Array<{ name: string; qty: number; weight: string | null }>;
  changes: Array<{ name: string; weight: string | null; before: number; after: number }>;
  comment: string | null;
  readyAt?: string;
  workflow?: WorkEvent[];
};

export const toKitchenDto = (event: KitchenEvent): KitchenEventDto => ({
  id: event.id,
  kind: event.kind,
  title: KITCHEN_TITLES[event.kind],
  bathTitle: event.bathTitle,
  movedFrom: event.movedFrom ?? null,
  movedTo: event.movedTo ?? null,
  at: new Date(event.at).toISOString(),
  time: clock(event.at),
  date: localDate(event.at),
  items: event.items.map((item) => ({ name: item.name, qty: item.qty, weight: item.weight ?? null })),
  changes: (event.changes ?? []).map((change) => ({ name: change.name, weight: change.weight ?? null, before: change.before, after: change.after })),
  comment: event.comment ?? null,
  ...(event.readyAt !== undefined ? { readyAt: new Date(event.readyAt).toISOString() } : {}),
});

export async function syncKitchen(records: LiveRecord[], window: Pick<WorkWindow, 'scopeStart' | 'to'>, now: number, firstRun: boolean) {
  const events = await updateJson<KitchenSnapshots, KitchenEvent[]>(SNAPSHOT_FILE, { records: {} }, (snapshots) =>
    diffKitchen(snapshots, records, window, now, { firstRun }));
  if (events.length || firstRun) {
    await updateJson<KitchenFeed>(FEED_FILE, { events: [] }, (feed) => {
      if (!Array.isArray(feed.events)) feed.events = [];
      feed.events.push(...events);
      feed.archive ??= {};
      for (const event of events) {
        if (event.kind === 'cancelled') feed.archive[event.id] = event;
      }
      const kept = feed.events.filter((event) => event.at >= now - FEED_KEEP_MS).slice(-FEED_MAX);
      feed.events.splice(0, feed.events.length, ...kept);
    });
  }
  return events;
}

export async function listKitchenFeed(date: string): Promise<KitchenEventDto[]> {
  const { events, actions } = await readJson<KitchenFeed>(FEED_FILE, { events: [] });
  return (Array.isArray(events) ? events : [])
    .filter((event) => workWindow(event.at).workDate === date)
    .sort((left, right) => right.at - left.at)
    .map((event) => ({ ...toKitchenDto(event), workflow: actions?.[String(event.recordId)] ?? [] }));
}


export async function listKitchenHistory() {
  const feed = await readJson<KitchenFeed>(FEED_FILE, { events: [] });
  return Object.values(feed.archive ?? {}).sort((a, b) => b.at - a.at).slice(0, 250)
    .map((event) => ({ ...toKitchenDto(event), workflow: feed.actions?.[String(event.recordId)] ?? [] }));
}

export async function applyKitchenAction(id: string, action: WorkAction, text: string, who: string) {
  return updateJson<KitchenFeed, { event: WorkEvent | null; order: KitchenEventDto } | null>(FEED_FILE, { events: [] }, (feed) => {
    const selected = feed.events.find((event) => event.id === id) ?? feed.archive?.[id];
    if (!selected) return null;
    const latest = [...feed.events].reverse().find((event) => event.recordId === selected.recordId) ?? selected;
    if (latest.kind === 'cancelled' || latest.kind === 'moved' || latest.id !== selected.id) return null;
    feed.actions ??= {};
    const actions = feed.actions[String(selected.recordId)] ??= [];
    const event = recordWorkAction(actions, action, who, Date.now(), text);
    if (event && action === 'done') {
      feed.archive ??= {};
      feed.archive[selected.id] = selected;
    }
    return { event, order: { ...toKitchenDto(selected), workflow: actions } };
  });
}
