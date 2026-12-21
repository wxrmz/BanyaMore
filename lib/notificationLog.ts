import { randomUUID } from 'crypto';
import { readJson, updateJson } from './jsonStore.ts';

export type NotificationLogEntry = {
  id: string;
  at: string;
  audience: 'worker' | 'client';
  channel: 'push';
  category: string;
  title: string;
  body: string;
  url?: string;
  dedupeKey?: string;
  sent: number;
  failed: number;
  source: 'auto' | 'manual' | 'scheduled';
  meta?: Record<string, unknown>;
};

const LOG_FILE = 'notification-log.json';
const DEDUPE_FILE = 'notification-dedupe.json';
const MAX_ENTRIES = 5_000;
const DEDUPE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

type LogFile = { entries: NotificationLogEntry[] };
type DedupeFile = { keys: Record<string, number> };

export async function wasSent(dedupeKey: string): Promise<boolean> {
  const { keys } = await readJson<DedupeFile>(DEDUPE_FILE, { keys: {} });
  const at = keys?.[dedupeKey];
  return typeof at === 'number' && at > Date.now() - DEDUPE_TTL_MS;
}

export async function logNotification(
  entry: Omit<NotificationLogEntry, 'id' | 'at'> & { at?: string },
): Promise<NotificationLogEntry> {
  const saved: NotificationLogEntry = { ...entry, id: randomUUID(), at: entry.at ?? new Date().toISOString() };

  await updateJson<LogFile>(LOG_FILE, { entries: [] }, (file) => {
    if (!Array.isArray(file.entries)) file.entries = [];
    file.entries.push(saved);
    if (file.entries.length > MAX_ENTRIES) file.entries.splice(0, file.entries.length - MAX_ENTRIES);
  });

  if (saved.dedupeKey) {
    const key = saved.dedupeKey;
    await updateJson<DedupeFile>(DEDUPE_FILE, { keys: {} }, (file) => {
      if (!file.keys || typeof file.keys !== 'object') file.keys = {};
      const cutoff = Date.now() - DEDUPE_TTL_MS;
      for (const [existing, at] of Object.entries(file.keys)) {
        if (typeof at !== 'number' || at <= cutoff) delete file.keys[existing];
      }
      file.keys[key] = Date.now();
    });
  }

  return saved;
}

export async function listNotifications(
  { audience, limit = 100 }: { audience?: NotificationLogEntry['audience']; limit?: number } = {},
): Promise<NotificationLogEntry[]> {
  const { entries } = await readJson<LogFile>(LOG_FILE, { entries: [] });
  const list = Array.isArray(entries) ? entries : [];
  return list
    .filter((entry) => !audience || entry.audience === audience)
    .slice(-Math.max(1, Math.min(limit, MAX_ENTRIES)))
    .reverse();
}
