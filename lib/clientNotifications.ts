import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { readJson, updateJson } from './jsonStore.ts';
import { listNotifications, logNotification, type NotificationLogEntry } from './notificationLog.ts';
import { sendPush, type PushPayload } from './push.ts';
import { getPost } from './clientContent.ts';
import { isMediaName } from './clientMedia.ts';
import {
  applyDeliveryResults, rememberDelivery,
  CATEGORIES,
  isAudience,
  listSubscribers,
  matchesAudience,
  type Audience,
  type Category,
  type Subscriber,
} from './clientSubscribers.ts';

export function sanitizeRedirectPath(value: unknown): string {
  if (typeof value !== 'string' || value.length > 500) return '/app';
  if (!/^\/(?![/\\])/.test(value) || /[\s\\\u0000-\u001f\u007f]/.test(value)) return '/app';
  return value;
}

export type DeliveryInput = {
  nid: string;
  title: string;
  body: string;
  url: string;
  image?: string;
  tag?: string;
  category: Category;
  source: NotificationLogEntry['source'];
  recipients: Subscriber[];
  meta?: Record<string, unknown>;
  windowEndKey?: string;
  countsTowardCap?: boolean;
};

const CONCURRENCY = 8;

export async function deliver(input: DeliveryInput, push = sendPush): Promise<{ sent: number; failed: number }> {
  const target = sanitizeRedirectPath(input.url);
  if (input.windowEndKey) {
    await applyDeliveryResults({
      windowSends: input.recipients.map((subscriber) => ({ ref: subscriber.ref, endKey: input.windowEndKey as string, countsTowardCap: input.countsTowardCap ?? false })),
    });
  }
  await rememberDelivery(input.recipients.map((subscriber) => subscriber.ref), {
    id: input.nid, at: new Date().toISOString(), title: input.title, body: input.body, url: target, image: input.image,
  });
  const secret = await clickSecret();
  const results = new Array<{ ok: boolean; gone: boolean; endpoint: string }>(input.recipients.length);
  let next = 0;
  const worker = async () => {
    while (next < input.recipients.length) {
      const index = next++;
      const subscriber = input.recipients[index];
      const payload: PushPayload = {
        title: input.title,
        body: input.body,
        url: `/api/app/go?n=${encodeURIComponent(input.nid)}&s=${encodeURIComponent(clickToken(secret, input.nid, subscriber.ref))}`,
        ...(input.tag ? { tag: input.tag } : {}),
        ...(input.image ? { image: input.image } : {}),
      };
      const [result] = await push(subscriber.subscription ? [subscriber.subscription] : [], payload, { ttlSeconds: 6 * 60 * 60, urgency: 'normal' });
      results[index] = result ?? { ok: false, gone: false, endpoint: '' };
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, input.recipients.length) }, worker));

  const sent = results.filter((result) => result.ok).length;
  const failed = results.length - sent;
  await applyDeliveryResults({ goneEndpoints: results.filter((result) => result.gone).map((result) => result.endpoint) });
  await logNotification({
    audience: 'client',
    channel: 'push',
    category: input.category,
    title: input.title,
    body: input.body,
    url: target,
    sent,
    failed,
    source: input.source,
    meta: { ...input.meta, nid: input.nid, recipients: input.recipients.length, gone: results.filter((result) => result.gone).length },
  });
  return { sent, failed };
}

const CLICKS_FILE = 'client-clicks.json';
const MAX_CLICK_NOTIFICATIONS = 5_000;
const MAX_REFS_PER_NOTIFICATION = 20_000;
type ClicksFile = { byNid: Record<string, { total: number; refs: string[] }> };

const NID = /^[0-9a-f-]{36}$/;
const REF = /^[A-Za-z0-9_-]{16}$/;

export async function findClientNotification(nid: string): Promise<NotificationLogEntry | null> {
  if (!NID.test(nid)) return null;
  const entries = await listNotifications({ audience: 'client', limit: 5_000 });
  return entries.find((entry) => entry.meta?.nid === nid) ?? null;
}

const SECRET_FILE = 'client-click-secret.json';
const secretState = globalThis as typeof globalThis & { __banyaClickSecret?: string };

export async function clickSecret(): Promise<string> {
  if (secretState.__banyaClickSecret) return secretState.__banyaClickSecret;
  const secret = await updateJson<{ secret?: string }, string>(SECRET_FILE, {}, (file) => {
    if (typeof file.secret !== 'string' || file.secret.length < 43) file.secret = randomBytes(32).toString('base64url');
    return file.secret;
  });
  secretState.__banyaClickSecret = secret;
  return secret;
}

const signClick = (secret: string, nid: string, ref: string) => createHmac('sha256', secret).update(`${nid}:${ref}`).digest('base64url').slice(0, 22);
export const clickToken = (secret: string, nid: string, ref: string) => `${ref}.${signClick(secret, nid, ref)}`;

export async function verifiedClickRef(nid: string, token: string | null): Promise<string | null> {
  const match = /^([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{22})$/.exec(token ?? '');
  if (!match || !NID.test(nid)) return null;
  const expected = Buffer.from(signClick(await clickSecret(), nid, match[1]));
  const actual = Buffer.from(match[2]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return (await listSubscribers()).some((subscriber) => subscriber.ref === match[1]) ? match[1] : null;
}

export async function recordClick(nid: string, ref: string) {
  await updateJson<ClicksFile>(CLICKS_FILE, { byNid: {} }, (file) => {
    if (!file.byNid || typeof file.byNid !== 'object') file.byNid = {};
    const item = file.byNid[nid] ?? { total: 0, refs: [] };
    item.total += 1;
    if (REF.test(ref) && !item.refs.includes(ref) && item.refs.length < MAX_REFS_PER_NOTIFICATION) item.refs.push(ref);
    file.byNid[nid] = item;
    const keys = Object.keys(file.byNid);
    for (const key of keys.slice(0, Math.max(0, keys.length - MAX_CLICK_NOTIFICATIONS))) delete file.byNid[key];
  });
}

export async function clickCounts(): Promise<Record<string, { total: number; unique: number }>> {
  const { byNid } = await readJson<ClicksFile>(CLICKS_FILE, { byNid: {} });
  return Object.fromEntries(Object.entries(byNid ?? {}).map(([nid, item]) => [nid, { total: item.total, unique: item.refs.length }]));
}

export type ManualNotification = {
  id: string;
  title: string;
  body: string;
  image?: string;
  postId?: string;
  url: string;
  category: Category;
  audience: Audience;
  sendAt?: string;
  status: 'scheduled' | 'sending' | 'sent' | 'cancelled' | 'failed';
  createdAt: string;
  createdBy: string;
  claimedAt?: string;
  sentAt?: string;
  sent?: number;
  failed?: number;
  error?: string;
};

export class NotificationInputError extends Error {}

const FILE = 'client-notifications.json';
const MAX_ITEMS = 2_000;
const STALE_SENDING_MS = 15 * 60 * 1000;
type NotificationsFile = { items: ManualNotification[] };
const empty = (): NotificationsFile => ({ items: [] });
const listOf = (file: NotificationsFile) => (Array.isArray(file.items) ? file.items : []);

export async function listManualNotifications(): Promise<ManualNotification[]> {
  return listOf(await readJson<NotificationsFile>(FILE, empty())).slice().reverse();
}

const clean = (value: unknown, max: number, label: string) => {
  if (typeof value !== 'string' || !value.trim()) throw new NotificationInputError(`Заполните поле «${label}».`);
  const result = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (result.length > max) throw new NotificationInputError(`Поле «${label}» длиннее ${max} символов.`);
  return result;
};

export async function createManualNotification(input: unknown, createdBy: string): Promise<ManualNotification> {
  if (!input || typeof input !== 'object') throw new NotificationInputError('Некорректные данные.');
  const source = input as Record<string, unknown>;
  const title = clean(source.title, 80, 'Заголовок');
  const body = clean(source.body, 300, 'Текст');
  if (!CATEGORIES.includes(source.category as Category)) throw new NotificationInputError('Выберите категорию.');
  if (!isAudience(source.audience)) throw new NotificationInputError('Выберите аудиторию.');
  const category = source.category as Category;
  const audience = source.audience;
  if (audience.startsWith('bath:') && category !== 'windows') throw new NotificationInputError('Аудитория «по бане» — только для категории «Свободные окна».');

  let image: string | undefined;
  if (source.image) {
    if (typeof source.image !== 'string' || !source.image.startsWith('/api/media/') || !isMediaName(source.image.slice(11))) {
      throw new NotificationInputError('Некорректное изображение.');
    }
    image = source.image;
  }
  let postId: string | undefined;
  let url = '/app';
  if (source.postId) {
    const post = typeof source.postId === 'string' ? await getPost(source.postId) : null;
    if (!post) throw new NotificationInputError('Публикация не найдена.');
    postId = post.id;
    url = `/app#post-${post.id}`;
    image ??= post.image;
  }
  if (source.url) {
    const raw = String(source.url).trim();
    if (!/^\/app(?:[/?#]|$)/.test(raw) || sanitizeRedirectPath(raw) !== raw) throw new NotificationInputError('Ссылка должна вести в приложение: начинаться с /app.');
    url = raw;
  }

  let sendAt: string | undefined;
  if (source.sendAt) {
    const ms = typeof source.sendAt === 'string' ? Date.parse(source.sendAt) : Number.NaN;
    if (!Number.isFinite(ms)) throw new NotificationInputError('Некорректное время отправки.');
    if (ms < Date.now() - 60_000) throw new NotificationInputError('Время отправки уже прошло.');
    if (ms > Date.now() + 366 * 24 * 60 * 60 * 1000) throw new NotificationInputError('Можно запланировать не больше чем на год.');
    sendAt = new Date(ms).toISOString();
  }

  const item: ManualNotification = {
    id: randomUUID(),
    title,
    body,
    url,
    category,
    audience,
    ...(image ? { image } : {}),
    ...(postId ? { postId } : {}),
    ...(sendAt ? { sendAt } : {}),
    status: sendAt ? 'scheduled' : 'sending',
    createdAt: new Date().toISOString(),
    createdBy: createdBy.slice(0, 100),
    ...(sendAt ? {} : { claimedAt: new Date().toISOString() }),
  };
  await updateJson<NotificationsFile>(FILE, empty(), (file) => {
    const list = listOf(file);
    list.push(item);
    while (list.length > MAX_ITEMS) {
      const index = list.findIndex((entry) => entry.status !== 'scheduled' && entry.status !== 'sending');
      if (index < 0) break;
      list.splice(index, 1);
    }
    file.items = list;
  });

  if (!sendAt) return sendClaimed(item);
  return item;
}

export async function cancelScheduled(id: string): Promise<boolean> {
  return updateJson<NotificationsFile, boolean>(FILE, empty(), (file) => {
    const item = listOf(file).find((entry) => entry.id === id);
    if (!item || item.status !== 'scheduled') return false;
    item.status = 'cancelled';
    return true;
  });
}

async function sendClaimed(item: ManualNotification): Promise<ManualNotification> {
  let patch: Partial<ManualNotification>;
  try {
    const recipients = (await listSubscribers()).filter((subscriber) => matchesAudience(subscriber, item.audience, item.category));
    const { sent, failed } = await deliver({
      nid: item.id,
      title: item.title,
      body: item.body,
      url: item.url,
      image: item.image,
      tag: `manual-${item.id}`,
      category: item.category,
      source: item.sendAt ? 'scheduled' : 'manual',
      recipients,
      meta: { audience: item.audience, postId: item.postId, createdBy: item.createdBy },
    });
    patch = { status: 'sent', sent, failed, sentAt: new Date().toISOString() };
  } catch {
    patch = { status: 'failed', error: 'Ошибка отправки.' };
  }
  return updateJson<NotificationsFile, ManualNotification>(FILE, empty(), (file) => {
    const stored = listOf(file).find((entry) => entry.id === item.id);
    if (stored) Object.assign(stored, patch);
    return { ...item, ...patch };
  });
}

export async function runDueNotifications(nowMs = Date.now()) {
  const stale: ManualNotification[] = [];
  const claimed = await updateJson<NotificationsFile, ManualNotification[]>(FILE, empty(), (file) => {
    const due: ManualNotification[] = [];
    for (const item of listOf(file)) {
      if (item.status === 'scheduled' && item.sendAt && Date.parse(item.sendAt) <= nowMs) {
        item.status = 'sending';
        item.claimedAt = new Date(nowMs).toISOString();
        due.push({ ...item });
      } else if (item.status === 'sending' && Date.parse(item.claimedAt ?? item.createdAt) < nowMs - STALE_SENDING_MS) {
        stale.push({ ...item });
      }
    }
    return due;
  });

  for (const item of stale) {
    const logged = await findClientNotification(item.id);
    await updateJson<NotificationsFile>(FILE, empty(), (file) => {
      const stored = listOf(file).find((entry) => entry.id === item.id);
      if (!stored || stored.status !== 'sending') return;
      Object.assign(stored, logged
        ? { status: 'sent', sent: logged.sent, failed: logged.failed, sentAt: logged.at }
        : { status: 'failed', error: 'Отправка прервана перезапуском сервера.' });
    });
  }

  for (const item of claimed) await sendClaimed(item);
}
