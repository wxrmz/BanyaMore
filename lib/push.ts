import { chmod } from 'fs/promises';
import path from 'path';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { updateJson } from './jsonStore.ts';

export type PushSubscriptionJSON = { endpoint: string; keys: { p256dh: string; auth: string } };

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  image?: string;
  data?: Record<string, unknown>;
};

export type PushOptions = { ttlSeconds?: number; urgency?: 'very-low' | 'low' | 'normal' | 'high' };

export type PushResult = { endpoint: string; ok: boolean; gone: boolean; status?: number; error?: string };

type VapidKeys = { publicKey: string; privateKey: string; subject: string };

const CONCURRENCY = 8;
const TIMEOUT_MS = 10_000;
const MAX_PAYLOAD_BYTES = 3_500;
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'push.apple.com', 'push.services.mozilla.com', 'notify.windows.com'];
const BASE64URL = /^[A-Za-z0-9_-]+=*$/;

const state = globalThis as typeof globalThis & { __banyaMoreVapid?: Promise<VapidKeys> };

export const vapidSubject = () => {
  const explicit = process.env.VAPID_SUBJECT?.trim();
  if (explicit) return explicit;
  try {
    const origin = new URL(process.env.ADMIN_PUBLIC_ORIGIN?.trim() ?? '');
    if (origin.protocol === 'https:') return origin.origin;
  } catch {
  }
  return 'mailto:admin@localhost';
};

const loadVapid = async (): Promise<VapidKeys> => {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (publicKey && privateKey) return { publicKey, privateKey, subject: vapidSubject() };

  const keys = await updateJson<Partial<VapidKeys>, { publicKey: string; privateKey: string }>('vapid.json', {}, (file) => {
    if (!file.publicKey || !file.privateKey) Object.assign(file, generateVAPIDKeys());
    return { publicKey: file.publicKey as string, privateKey: file.privateKey as string };
  });
  await chmod(path.join(process.cwd(), 'data', 'vapid.json'), 0o600).catch(() => undefined);
  return { ...keys, subject: vapidSubject() };
};

const vapid = () => {
  state.__banyaMoreVapid ??= loadVapid().catch((error) => {
    state.__banyaMoreVapid = undefined;
    throw error;
  });
  return state.__banyaMoreVapid;
};

export async function getVapidPublicKey(): Promise<string> {
  return (await vapid()).publicKey;
}

export const isValidSubscription = (value: unknown): value is PushSubscriptionJSON => {
  if (!value || typeof value !== 'object') return false;
  const { endpoint, keys } = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof endpoint !== 'string' || endpoint.length < 20 || endpoint.length > 2048) return false;
  if (!keys || typeof keys !== 'object') return false;
  const { p256dh, auth } = keys;
  if (typeof p256dh !== 'string' || p256dh.length < 40 || p256dh.length > 200 || !BASE64URL.test(p256dh)) return false;
  if (typeof auth !== 'string' || auth.length < 8 || auth.length > 64 || !BASE64URL.test(auth)) return false;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
    return PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
};

const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

const withTimeout = <T>(promise: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Push timeout')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });

export async function sendPush(
  subs: PushSubscriptionJSON[],
  payload: PushPayload,
  opts: PushOptions = {},
): Promise<PushResult[]> {
  if (!subs.length) return [];
  const body = JSON.stringify({ ...payload, title: clip(payload.title, 120), body: clip(payload.body, 600), urgency: opts.urgency });
  if (Buffer.byteLength(body) > MAX_PAYLOAD_BYTES) {
    return subs.map((sub) => ({ endpoint: sub.endpoint, ok: false, gone: false, error: 'Payload too large' }));
  }

  let keys: VapidKeys;
  try {
    keys = await vapid();
  } catch {
    return subs.map((sub) => ({ endpoint: sub.endpoint, ok: false, gone: false, error: 'VAPID keys unavailable' }));
  }

  const sendOne = async (sub: PushSubscriptionJSON): Promise<PushResult> => {
    if (!isValidSubscription(sub)) return { endpoint: String((sub as { endpoint?: unknown })?.endpoint ?? ''), ok: false, gone: true, error: 'Invalid subscription' };
    try {
      const response = await withTimeout(sendNotification(sub, body, {
        vapidDetails: keys,
        TTL: Math.max(0, Math.min(opts.ttlSeconds ?? 60 * 60 * 12, 60 * 60 * 24 * 28)),
        urgency: opts.urgency ?? 'normal',
        timeout: TIMEOUT_MS,
        contentEncoding: 'aes128gcm',
      }), TIMEOUT_MS + 2_000);
      return { endpoint: sub.endpoint, ok: true, gone: false, status: response.statusCode };
    } catch (error) {
      const status = (error as { statusCode?: unknown })?.statusCode;
      const code = typeof status === 'number' ? status : undefined;
      return {
        endpoint: sub.endpoint,
        ok: false,
        gone: code === 404 || code === 410,
        status: code,
        error: clip(error instanceof Error ? error.message : 'Push failed', 200),
      };
    }
  };

  const results: PushResult[] = new Array(subs.length);
  let next = 0;
  const worker = async () => {
    while (next < subs.length) {
      const index = next++;
      results[index] = await sendOne(subs[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, subs.length) }, worker));
  return results;
}
