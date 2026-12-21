import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === 'next/headers' || specifier === 'next/server' ? `${specifier}.js` : specifier, context),
});

const originalCwd = process.cwd();
const tempDir = mkdtempSync(path.join(tmpdir(), 'banya-security-'));
process.chdir(tempDir);
process.env.ADMIN_SESSION_SECRET = 'test-secret-'.padEnd(40, 'x');
process.env.ADMIN_OWNER_LOGIN = 'owner';
process.env.ADMIN_OWNER_PASSWORD = 'owner-password-123';

const { authenticateAdminCredentials, clearFailedAccountLogins, createSessionValue, getAdminSessionFromValue, isAccountLoginRateLimited, recordFailedAccountLogin } = await import('./adminAuth.ts');
const { isSessionRevoked, revokeSession } = await import('./adminSessionRevocation.ts');
const { readCalendarNote, writeCalendarNote } = await import('./calendarNote.ts');
const { listSubscribers, saveSubscriber, touchSubscriber } = await import('./clientSubscribers.ts');

const dataFile = (name) => path.join(tempDir, 'data', name);

test.after(() => {
  process.chdir(originalCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

test('env admin credentials of a different length are rejected', async () => {
  assert.equal(await authenticateAdminCredentials('owner', 'owner-password-12'), null);
  assert.equal((await authenticateAdminCredentials('owner', 'owner-password-123'))?.role, 'owner');
});

test('per-account login limit blocks after 20 failures from any IP, case-insensitive, and clears on success', () => {
  for (let i = 0; i < 19; i++) recordFailedAccountLogin('Owner');
  assert.equal(isAccountLoginRateLimited('owner'), false);
  recordFailedAccountLogin(' OWNER ');
  assert.equal(isAccountLoginRateLimited('owner'), true);
  assert.equal(isAccountLoginRateLimited('director'), false);
  clearFailedAccountLogins('owner');
  assert.equal(isAccountLoginRateLimited('owner'), false);
});

test('env admin session dies when the account password changes', () => {
  const cookie = createSessionValue({ login: 'owner', role: 'owner' }, 3600);
  assert.equal(getAdminSessionFromValue(cookie)?.role, 'owner');
  process.env.ADMIN_OWNER_PASSWORD = 'owner-password-456';
  try {
    assert.equal(getAdminSessionFromValue(cookie), null);
  } finally {
    process.env.ADMIN_OWNER_PASSWORD = 'owner-password-123';
  }
  assert.equal(getAdminSessionFromValue(cookie)?.role, 'owner');
});

test('revoked sessions are persisted atomically', async () => {
  await revokeSession('sid-1', Date.now() + 60_000);
  assert.equal(isSessionRevoked('sid-1'), true);
  assert.ok(JSON.parse(readFileSync(dataFile('admin-revoked-sessions.json'), 'utf8'))['sid-1'] > Date.now());
});

test('calendar note round-trips through the json store', async () => {
  const note = await writeCalendarNote('  Санитарный   день ');
  assert.equal(note.text, 'Санитарный день');
  assert.deepEqual(await readCalendarNote(), note);
  await assert.rejects(() => writeCalendarNote('x'.repeat(181)));
});

const push = (suffix) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${suffix}`, keys: { p256dh: 'p'.repeat(60), auth: 'a'.repeat(16) } });

test('touch skips unknown ids and recent records without rewriting the file', async () => {
  const file = dataFile('client-subscribers.json');
  rmSync(file, { force: true });
  assert.equal(await touchSubscriber('x'.repeat(43)), null);
  assert.equal(existsSync(file), false);

  const { id } = await saveSubscriber({ subscription: push('touch'), categories: { windows: true }, consents: { personalData: true } });
  const before = readFileSync(file, 'utf8');
  assert.ok(await touchSubscriber(id));
  assert.equal(readFileSync(file, 'utf8'), before);

  const stored = JSON.parse(before);
  stored.subscribers[0].lastSeenAt = '2020-01-01T00:00:00.000Z';
  writeFileSync(file, JSON.stringify(stored));
  const touched = await touchSubscriber(id);
  assert.ok(Date.parse(touched.lastSeenAt) > Date.parse('2026-01-01'));
});

test('subscriber cap counts only active records and prunes disabled/stale ones', async () => {
  const now = new Date().toISOString();
  const record = (index, overrides) => ({
    idHash: `h${index}`, ref: `r${index}`, subscription: null, categories: {}, windowPrefs: {},
    consents: { personalData: now }, createdAt: now, lastSeenAt: now, disabled: false, ...overrides,
  });
  const subscribers = Array.from({ length: 20_000 }, (_, index) =>
    record(index, index % 2 ? { disabled: true } : { lastSeenAt: '2020-01-01T00:00:00.000Z' }));
  subscribers[0] = record(0, {});
  mkdirSync(path.join(tempDir, 'data'), { recursive: true });
  writeFileSync(dataFile('client-subscribers.json'), JSON.stringify({ subscribers }));

  await saveSubscriber({ subscription: push('fresh'), categories: { windows: true }, consents: { personalData: true } });
  assert.equal((await listSubscribers()).length, 2);

  writeFileSync(dataFile('client-subscribers.json'), JSON.stringify({ subscribers: subscribers.map((_, index) => record(index, {})) }));
  await assert.rejects(
    () => saveSubscriber({ subscription: push('full'), categories: { windows: true }, consents: { personalData: true } }),
    /временно недоступна/,
  );
});

test('private JSON writes keep the previous version and clean up after serialization errors', async () => {
  const { updateJson } = await import('./jsonStore.ts');
  const { statSync, readdirSync } = await import('node:fs');
  const name = 'private-test.json';
  await updateJson(name, {}, data => { data.version = 1; });
  if (process.platform !== 'win32') assert.equal(statSync(dataFile(name)).mode & 0o077, 0);
  await assert.rejects(updateJson(name, {}, data => { data.loop = data; }), TypeError);
  assert.deepEqual(JSON.parse(readFileSync(dataFile(name), 'utf8')), { version: 1 });
  assert.equal(readdirSync(dataFile('')).some(file => file.endsWith('.tmp')), false);
});

test('unchanged background updates skip disk replacement and concurrent changes are serialized', async () => {
  const { updateJson } = await import('./jsonStore.ts');
  const { statSync } = await import('node:fs');
  const name = 'counter-test.json';
  await updateJson(name, { n: 0 }, () => {});
  const before = statSync(dataFile(name));
  await updateJson(name, {}, () => {});
  assert.equal(statSync(dataFile(name)).ino, before.ino);
  await Promise.all(Array.from({ length: 20 }, () => updateJson(name, {}, data => { data.n++; })));
  assert.equal(JSON.parse(readFileSync(dataFile(name), 'utf8')).n, 20);
});
