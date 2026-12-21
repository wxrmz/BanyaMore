import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { readJson, updateJson } from './jsonStore.ts';
import { isValidSubscription, type PushSubscriptionJSON } from './push.ts';
import {
  BATH_IDS,
  DEFAULT_WINDOW_PREFS,
  isBathId,
  matchesWindowPrefs,
  type BathId,
  type FreeWindow,
  type WindowPrefs,
} from './freeWindows.ts';

export const CATEGORIES = ['windows', 'events', 'news', 'offers'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Categories = Record<Category, boolean>;
export const MARKETING_CATEGORIES: Category[] = ['events', 'news', 'offers'];

export type Watch = { bath: BathId; date: string; from: string; to: string; key: string };
export type InboxMessage = { id: string; at: string; title: string; body: string; url: string; image?: string };

export type Subscriber = {
  watches?: Watch[];
  inbox?: InboxMessage[];
  idHash: string;
  ref: string;
  subscription: PushSubscriptionJSON | null;
  categories: Categories;
  windowPrefs: WindowPrefs;
  consents: { personalData: string; marketing?: string };
  createdAt: string;
  lastSeenAt: string;
  disabled: boolean;
  windowNotified?: Record<string, number>;
  windowSentAt?: number[];
};

export type SubscriberView = Pick<Subscriber, 'categories' | 'windowPrefs' | 'disabled' | 'createdAt'> & {
  consents: { personalData: boolean; marketing: boolean };
  hasPush: boolean;
};

export type Audience = 'all' | 'events' | 'news' | 'offers' | `bath:${BathId}`;

export class SubscriberInputError extends Error {}

const FILE = 'client-subscribers.json';
const MAX_SUBSCRIBERS = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_MS = 90 * DAY_MS;
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;
const ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;

type SubscriberFile = { subscribers: Subscriber[] };
const empty = (): SubscriberFile => ({ subscribers: [] });

export const hashId = (id: string) => createHash('sha256').update(id).digest('hex');
export const isValidSubscriberId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);
const sameHash = (left: string, right: string) => left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));

const listOf = (file: SubscriberFile) => (Array.isArray(file.subscribers) ? file.subscribers : []);

export function toView(subscriber: Subscriber): SubscriberView {
  return {
    categories: subscriber.categories,
    windowPrefs: subscriber.windowPrefs,
    disabled: subscriber.disabled,
    createdAt: subscriber.createdAt,
    consents: { personalData: Boolean(subscriber.consents.personalData), marketing: Boolean(subscriber.consents.marketing) },
    hasPush: Boolean(subscriber.subscription),
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):([03]0)$/;

export function sanitizeCategories(value: unknown): Categories {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(CATEGORIES.map((category) => [category, source[category] === true])) as Categories;
}

export function sanitizeWindowPrefs(value: unknown): WindowPrefs {
  if (value === undefined || value === null) return { ...DEFAULT_WINDOW_PREFS };
  if (typeof value !== 'object') throw new SubscriberInputError('Некорректные настройки окон.');
  const input = value as Record<string, unknown>;
  const prefs: WindowPrefs = { ...DEFAULT_WINDOW_PREFS };

  if (input.baths !== undefined && input.baths !== 'any') {
    if (!Array.isArray(input.baths) || input.baths.length === 0 || input.baths.length > BATH_IDS.length || !input.baths.every(isBathId)) {
      throw new SubscriberInputError('Выберите баню.');
    }
    prefs.baths = BATH_IDS.filter((id) => (input.baths as string[]).includes(id));
  }
  for (const key of ['dateFrom', 'dateTo'] as const) {
    const raw = input[key];
    if (raw === undefined || raw === null || raw === '') continue;
    if (typeof raw !== 'string' || !DATE.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) throw new SubscriberInputError('Некорректная дата.');
    prefs[key] = raw;
  }
  if (prefs.dateFrom && prefs.dateTo && prefs.dateTo < prefs.dateFrom) throw new SubscriberInputError('Дата «по» раньше даты «с».');
  if (input.days !== undefined) {
    if (!['any', 'weekdays', 'weekends'].includes(input.days as string)) throw new SubscriberInputError('Некорректные дни недели.');
    prefs.days = input.days as WindowPrefs['days'];
  }
  const hasFrom = input.timeFrom !== undefined && input.timeFrom !== null && input.timeFrom !== '';
  const hasTo = input.timeTo !== undefined && input.timeTo !== null && input.timeTo !== '';
  if (hasFrom || hasTo) {
    if (!hasFrom || !hasTo || typeof input.timeFrom !== 'string' || typeof input.timeTo !== 'string'
      || !TIME.test(input.timeFrom) || !TIME.test(input.timeTo) || input.timeFrom === input.timeTo) {
      throw new SubscriberInputError('Укажите время «с» и «до» (шаг 30 минут).');
    }
    prefs.timeFrom = input.timeFrom;
    prefs.timeTo = input.timeTo;
  }
  if (input.minDurationMinutes !== undefined) {
    const minutes = Number(input.minDurationMinutes);
    if (!Number.isInteger(minutes) || minutes < 120 || minutes > 720 || minutes % 30 !== 0) {
      throw new SubscriberInputError('Минимальная длительность — от 2 до 12 часов.');
    }
    prefs.minDurationMinutes = minutes;
  }
  if (input.mode !== undefined) {
    if (input.mode !== 'all' && input.mode !== 'sudden') throw new SubscriberInputError('Некорректный режим.');
    prefs.mode = input.mode;
  }
  return prefs;
}

export function canReceive(subscriber: Subscriber, category: Category) {
  if (subscriber.disabled || !subscriber.subscription || !subscriber.consents?.personalData) return false;
  if (subscriber.categories?.[category] !== true) return false;
  return !MARKETING_CATEGORIES.includes(category) || Boolean(subscriber.consents.marketing);
}

export const isAudience = (value: unknown): value is Audience =>
  value === 'all' || value === 'events' || value === 'news' || value === 'offers'
  || (typeof value === 'string' && value.startsWith('bath:') && isBathId(value.slice(5)));

export function matchesAudience(subscriber: Subscriber, audience: Audience, category: Category) {
  if (!canReceive(subscriber, category)) return false;
  if (audience === 'all') return true;
  if (audience.startsWith('bath:')) {
    const bath = audience.slice(5) as BathId;
    const baths = subscriber.windowPrefs?.baths ?? 'any';
    return canReceive(subscriber, 'windows') && (baths === 'any' || baths.includes(bath));
  }
  return canReceive(subscriber, audience as Category);
}

export function isQuietTime(minutes: number, quietStart: string, quietEnd: string) {
  const toMin = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const start = toMin(quietStart);
  const end = toMin(quietEnd);
  if (start === end) return false;
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

export function pickWindowForSubscriber(
  subscriber: Subscriber,
  windows: FreeWindow[],
  sudden: Set<string>,
  { nowMs, dailyCap, onlySudden = false }: { nowMs: number; dailyCap: number; onlySudden?: boolean },
): FreeWindow | null {
  if (!canReceive(subscriber, 'windows')) return null;
  const requested = [
    ...(subscriber.watches ?? []).map(w => w.bath + ':' + w.date + ':' + w.from),
    ...(subscriber.inbox ?? []).filter(m => m.url.startsWith('/app?window=')).map(m => m.url.slice(12)),
  ];
  const recent = (subscriber.windowSentAt ?? []).filter((at) => at > nowMs - DAY_MS);
  if (recent.length >= dailyCap) return null;
  const notified = subscriber.windowNotified ?? {};
  const candidates = windows.filter((window) => {
    const isSudden = sudden.has(window.endKey);
    if (onlySudden && !isSudden) return false;
    if (notified[window.endKey]) return false;
    const base = Date.parse(window.date + 'T00:00:00+10:00');
    if (requested.some(key => {
      const [bath, date, hour, minute] = key.split(':');
      const start = Date.parse(date + 'T' + hour + ':' + minute + ':00+10:00');
      return bath === window.bathId && start >= base + window.startMin * 60000 && start < base + window.endMin * 60000;
    })) return false;
    return matchesWindowPrefs(subscriber.windowPrefs ?? DEFAULT_WINDOW_PREFS, window, { sudden: isSudden });
  });
  return candidates.find((window) => sudden.has(window.endKey)) ?? candidates[0] ?? null;
}

export async function listSubscribers(): Promise<Subscriber[]> {
  return listOf(await readJson<SubscriberFile>(FILE, empty()));
}

export async function getSubscriber(id: string): Promise<Subscriber | null> {
  if (!isValidSubscriberId(id)) return null;
  const hash = hashId(id);
  return (await listSubscribers()).find((item) => sameHash(item.idHash, hash)) ?? null;
}

export type SaveInput = {
  id?: unknown;
  subscription?: unknown;
  categories?: unknown;
  windowPrefs?: unknown;
  consents?: unknown;
};

export async function saveSubscriber(input: SaveInput): Promise<{ id: string; view: SubscriberView }> {
  const consents = input.consents && typeof input.consents === 'object' ? (input.consents as Record<string, unknown>) : {};
  if (consents.personalData !== true) throw new SubscriberInputError('Нужно согласие на обработку персональных данных.');
  const categories = sanitizeCategories(input.categories);
  if (MARKETING_CATEGORIES.some((category) => categories[category]) && consents.marketing !== true) {
    throw new SubscriberInputError('Для мероприятий, новостей и акций нужно согласие на получение рекламных уведомлений.');
  }
  const windowPrefs = sanitizeWindowPrefs(input.windowPrefs);
  const subscription = input.subscription === undefined || input.subscription === null ? null : input.subscription;
  if (subscription !== null && !isValidSubscription(subscription)) throw new SubscriberInputError('Некорректная подписка на уведомления.');
  const push = subscription
    ? { endpoint: subscription.endpoint, keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth } }
    : null;

  const existingId = input.id === undefined || input.id === null ? null : input.id;
  if (existingId !== null && !isValidSubscriberId(existingId)) throw new SubscriberInputError('Подписка не найдена.');
  if (existingId === null && !push) throw new SubscriberInputError('Разрешите уведомления в браузере.');

  const now = new Date().toISOString();
  return updateJson<SubscriberFile, { id: string; view: SubscriberView }>(FILE, empty(), (file) => {
    let list = listOf(file);
    let subscriber: Subscriber | undefined;
    let id = existingId;
    if (id) {
      const hash = hashId(id);
      subscriber = list.find((item) => sameHash(item.idHash, hash));
      if (!subscriber) throw new SubscriberInputError('Подписка не найдена. Подключите уведомления заново.');
    } else {
      if (list.length >= MAX_SUBSCRIBERS) {
        const staleBefore = Date.now() - STALE_MS;
        list = list.filter((item) => !item.disabled && Date.parse(item.lastSeenAt) > staleBefore);
      }
      if (list.length >= MAX_SUBSCRIBERS) throw new SubscriberInputError('Подписка временно недоступна.');
      id = randomBytes(32).toString('base64url');
      subscriber = {
        idHash: hashId(id),
        ref: randomBytes(12).toString('base64url'),
        subscription: null,
        categories,
        windowPrefs,
        consents: { personalData: now },
        createdAt: now,
        lastSeenAt: now,
        disabled: false,
      };
      list.push(subscriber);
    }

    if (push) {
      for (let index = list.length - 1; index >= 0; index -= 1) {
        if (list[index] !== subscriber && list[index].subscription?.endpoint === push.endpoint) list.splice(index, 1);
      }
      subscriber.subscription = push;
      subscriber.disabled = false;
    }
    subscriber.categories = categories;
    if (!categories.windows) delete subscriber.watches;
    subscriber.windowPrefs = windowPrefs;
    subscriber.consents = {
      personalData: subscriber.consents?.personalData || now,
      ...(consents.marketing === true ? { marketing: subscriber.consents?.marketing || now } : {}),
    };
    subscriber.lastSeenAt = now;
    file.subscribers = list;
    return { id: id as string, view: toView(subscriber) };
  });
}

export async function deleteSubscriber(id: string): Promise<boolean> {
  if (!isValidSubscriberId(id)) return false;
  const hash = hashId(id);
  return updateJson<SubscriberFile, boolean>(FILE, empty(), (file) => {
    const list = listOf(file);
    const next = list.filter((item) => !sameHash(item.idHash, hash));
    file.subscribers = next;
    return next.length !== list.length;
  });
}

export async function touchSubscriber(id: string): Promise<Subscriber | null> {
  const current = await getSubscriber(id);
  if (!current || Date.parse(current.lastSeenAt) > Date.now() - TOUCH_INTERVAL_MS) return current;
  const hash = hashId(id);
  return updateJson<SubscriberFile, Subscriber | null>(FILE, empty(), (file) => {
    const subscriber = listOf(file).find((item) => sameHash(item.idHash, hash));
    if (subscriber) subscriber.lastSeenAt = new Date().toISOString();
    return subscriber ? structuredClone(subscriber) : null;
  });
}

export async function applyDeliveryResults({
  goneEndpoints = [],
  windowSends = [],
}: {
  goneEndpoints?: string[];
  windowSends?: Array<{ ref: string; endKey: string; countsTowardCap: boolean }>;
}) {
  if (!goneEndpoints.length && !windowSends.length) return;
  const gone = new Set(goneEndpoints);
  const nowMs = Date.now();
  await updateJson<SubscriberFile>(FILE, empty(), (file) => {
    const byRef = new Map(listOf(file).map((item) => [item.ref, item]));
    for (const subscriber of listOf(file)) {
      if (subscriber.subscription && gone.has(subscriber.subscription.endpoint)) {
        subscriber.subscription = null;
        subscriber.disabled = true;
      }
    }
    for (const send of windowSends) {
      const subscriber = byRef.get(send.ref);
      if (!subscriber) continue;
      subscriber.windowNotified = { ...(subscriber.windowNotified ?? {}), [send.endKey]: nowMs };
      if (send.countsTowardCap) subscriber.windowSentAt = [...(subscriber.windowSentAt ?? []).filter((at) => at > nowMs - DAY_MS), nowMs];
    }
  });
}

export async function pruneWindowMarks(todayIso: string) {
  await updateJson<SubscriberFile>(FILE, empty(), (file) => {
    const nowMs = Date.now();
    for (const subscriber of listOf(file)) {
      if (subscriber.windowNotified) {
        for (const key of Object.keys(subscriber.windowNotified)) {
          if ((key.split(':').slice(1).join(':').slice(0, 10)) < todayIso) delete subscriber.windowNotified[key];
        }
      }
      if (subscriber.windowSentAt) subscriber.windowSentAt = subscriber.windowSentAt.filter((at) => at > nowMs - DAY_MS);
    }
  });
}

export async function rememberDelivery(refs: string[], message: InboxMessage) {
  if (!refs.length) return;
  const recipients = new Set(refs);
  await updateJson<SubscriberFile>(FILE, empty(), file => {
    for (const s of listOf(file)) {
      if (!recipients.has(s.ref)) continue;
      s.inbox = [message, ...(s.inbox ?? []).filter(m => m.id !== message.id)].slice(0, 100);
    }
  });
}

export function changeWatches(ref: string, update: (watches: Watch[]) => Watch[]) {
  return updateJson<SubscriberFile, Subscriber | null>(FILE, empty(), file => {
    const s = listOf(file).find(item => item.ref === ref);
    if (!s || !canReceive(s, 'windows')) return null;
    s.watches = update(s.watches ?? []);
    return s;
  });
}
