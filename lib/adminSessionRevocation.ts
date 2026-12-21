import { readFileSync } from 'fs';
import path from 'path';
import { updateJson } from './jsonStore.ts';

const FILE = 'admin-revoked-sessions.json';
const revokedPath = path.join(process.cwd(), 'data', FILE);
const MAX_REVOKED = 5_000;

const globalState = globalThis as typeof globalThis & {
  __banyaMoreRevokedSessions?: Map<string, number>;
};

const load = () => {
  const revoked = new Map<string, number>();
  try {
    const raw = JSON.parse(readFileSync(revokedPath, 'utf8')) as Record<string, unknown>;
    const now = Date.now();
    for (const [sid, expiresAt] of Object.entries(raw)) {
      if (typeof expiresAt === 'number' && expiresAt > now) revoked.set(sid, expiresAt);
    }
  } catch {
  }
  return revoked;
};

const revoked = globalState.__banyaMoreRevokedSessions ?? load();
globalState.__banyaMoreRevokedSessions = revoked;

const prune = () => {
  const now = Date.now();
  for (const [sid, expiresAt] of revoked) {
    if (expiresAt <= now) revoked.delete(sid);
  }
  while (revoked.size > MAX_REVOKED) {
    const oldest = revoked.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    revoked.delete(oldest);
  }
};

export const isSessionRevoked = (sid: string) => {
  const expiresAt = revoked.get(sid);
  return expiresAt !== undefined && expiresAt > Date.now();
};

export async function revokeSession(sid: string, expiresAt: number) {
  if (!sid || expiresAt <= Date.now()) return;
  revoked.set(sid, expiresAt);
  prune();
  try {
    await updateJson<Record<string, number>>(FILE, {}, (stored) => {
      for (const sid of Object.keys(stored)) delete stored[sid];
      Object.assign(stored, Object.fromEntries(revoked));
    });
  } catch {
  }
}
