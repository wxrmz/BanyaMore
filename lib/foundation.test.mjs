import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === 'next/headers' || specifier === 'next/server' ? `${specifier}.js` : specifier, context),
});

const originalCwd = process.cwd();
const tempDir = mkdtempSync(path.join(tmpdir(), 'banya-foundation-'));
process.chdir(tempDir);
process.env.ADMIN_SESSION_SECRET = 'test-secret-'.padEnd(40, 'x');
process.env.ADMIN_OWNER_LOGIN = 'owner';
process.env.ADMIN_OWNER_PASSWORD = 'owner-password-123';

const { hashPassword, verifyPassword, createWorker, updateWorker, listWorkers, verifyWorkerCredentials } = await import('./workers.ts');
const { authenticateAdminCredentials, createSessionValue, getAdminSessionFromValue } = await import('./adminAuth.ts');
const { isValidSubscription, vapidSubject } = await import('./push.ts');
const { readJson, updateJson } = await import('./jsonStore.ts');
const { registerJob, runJob, tick, JOB_TIMEOUT_MS } = await import('./scheduler.ts');
const { subscribeWorker, unsubscribeWorker } = await import('./workerSubscriptions.ts');
const { deleteWorker } = await import('./workers.ts');
const { logNotification, wasSent, listNotifications } = await import('./notificationLog.ts');

test.after(() => {
  process.chdir(originalCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

test('scrypt password hashing verifies only the right password', async () => {
  const hash = hashPassword('correct horse');
  assert.match(hash, /^scrypt\$[\w-]+\$[\w-]+$/);
  assert.notEqual(hash, hashPassword('correct horse'));
  assert.equal(await verifyPassword('correct horse', hash), true);
  assert.equal(await verifyPassword('wrong horse', hash), false);
  assert.equal(await verifyPassword('correct horse', 'plain$x$y'), false);
});

test('worker logins are unique (also against env accounts) and passwords bounded', async () => {
  await assert.rejects(createWorker({ login: 'owner', name: 'A', password: 'password-1', permissions: { cleaning: true, kitchen: false } }), /занят/);
  await assert.rejects(createWorker({ login: 'anna', name: 'A', password: 'short', permissions: { cleaning: true, kitchen: false } }), /Пароль/);
  await createWorker({ login: 'anna', name: 'Анна', password: 'password-1', permissions: { cleaning: true, kitchen: false } });
  await assert.rejects(createWorker({ login: 'ANNA', name: 'B', password: 'password-2', permissions: { cleaning: false, kitchen: true } }), /занят/);
  const workers = await listWorkers();
  assert.equal(workers.length, 1);
  assert.equal('passwordHash' in workers[0], false);
});

test('worker session is rejected when disabled, deleted or password reset', async () => {
  const worker = await createWorker({ login: 'ivan', name: 'Иван', password: 'password-1', permissions: { cleaning: false, kitchen: true } });
  assert.equal(await verifyWorkerCredentials('ivan', 'nope-nope'), null);
  const identity = await authenticateAdminCredentials('ivan', 'password-1');
  assert.equal(identity?.role, 'worker');
  assert.equal(identity?.workerId, worker.id);

  const cookie = createSessionValue(identity, 3600);
  assert.deepEqual(getAdminSessionFromValue(cookie)?.permissions, { cleaning: false, kitchen: true });

  await updateWorker(worker.id, { permissions: { cleaning: true, kitchen: true } });
  assert.deepEqual(getAdminSessionFromValue(cookie)?.permissions, { cleaning: true, kitchen: true });

  await updateWorker(worker.id, { disabled: true });
  assert.equal(getAdminSessionFromValue(cookie), null);
  assert.equal(await authenticateAdminCredentials('ivan', 'password-1'), null);

  await updateWorker(worker.id, { disabled: false });
  assert.equal(getAdminSessionFromValue(cookie)?.login, 'ivan');

  await updateWorker(worker.id, { password: 'password-2' });
  assert.equal(getAdminSessionFromValue(cookie), null);

  assert.equal((await authenticateAdminCredentials('owner', 'owner-password-123'))?.role, 'owner');
});

test('isValidSubscription accepts real push services only', () => {
  const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
  assert.equal(isValidSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys }), true);
  assert.equal(isValidSubscription({ endpoint: 'https://web.push.apple.com/QGf0abc', keys }), true);
  assert.equal(isValidSubscription({ endpoint: 'http://fcm.googleapis.com/fcm/send/abc123', keys }), false);
  assert.equal(isValidSubscription({ endpoint: 'https://169.254.169.254/latest/meta-data', keys }), false);
  assert.equal(isValidSubscription({ endpoint: 'https://evilpush.apple.com.example.org/x/y/z', keys }), false);
  assert.equal(isValidSubscription({ endpoint: `https://fcm.googleapis.com/${'a'.repeat(2100)}`, keys }), false);
  assert.equal(isValidSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: 'short', auth: 'a'.repeat(22) } }), false);
  assert.equal(isValidSubscription(null), false);
});

test('notification log dedupes by key and keeps entries newest first', async () => {
  assert.equal(await wasSent('cleaning:1'), false);
  await logNotification({ audience: 'worker', channel: 'push', category: 'cleaning', title: 'T', body: 'B', dedupeKey: 'cleaning:1', sent: 1, failed: 0, source: 'auto' });
  await logNotification({ audience: 'client', channel: 'push', category: 'news', title: 'N', body: 'B', sent: 0, failed: 0, source: 'manual' });
  assert.equal(await wasSent('cleaning:1'), true);
  assert.equal(await wasSent('cleaning:2'), false);
  const all = await listNotifications();
  assert.deepEqual(all.map((entry) => entry.title), ['N', 'T']);
  assert.deepEqual((await listNotifications({ audience: 'worker' })).map((entry) => entry.title), ['T']);
});

test('updateJson moves a corrupt file aside instead of overwriting it with the fallback', async () => {
  mkdirSync('data', { recursive: true });
  writeFileSync('data/corrupt-test.json', '{"items": [1, 2');
  assert.deepEqual(await readJson('corrupt-test.json', { items: [] }), { items: [] });
  await updateJson('corrupt-test.json', { items: [] }, (file) => { file.items.push(3); });
  assert.deepEqual(JSON.parse(readFileSync('data/corrupt-test.json', 'utf8')), { items: [3] });
  const backups = readdirSync('data').filter((name) => name.startsWith('corrupt-test.json.corrupt-'));
  assert.equal(backups.length, 1);
  assert.equal(readFileSync(path.join('data', backups[0]), 'utf8'), '{"items": [1, 2');
  await updateJson('fresh-test.json', { n: 0 }, (file) => { file.n += 1; });
  assert.equal(existsSync('data/fresh-test.json'), true);
});

test('concurrent updateJson calls on one file do not lose writes', async () => {
  await Promise.all(Array.from({ length: 20 }, () => updateJson('counter-test.json', { n: 0 }, (file) => { file.n += 1; })));
  assert.equal((await readJson('counter-test.json', { n: 0 })).n, 20);
});

test('re-registering a running job keeps one state object (it does not stay "running" forever)', async () => {
  const state = globalThis.__banyaMoreScheduler;
  registerJob('test-job', 1_000, () => undefined);
  const job = state.jobs.get('test-job');
  job.running = true;
  const replacement = () => 'new';
  registerJob('test-job', 2_000, replacement);
  assert.equal(state.jobs.get('test-job'), job);
  assert.equal(job.fn, replacement);
  assert.equal(job.intervalMs, 2_000);
  state.jobs.delete('test-job');
});

test('VAPID subject: env, then https ADMIN_PUBLIC_ORIGIN, then placeholder', () => {
  const saved = { subject: process.env.VAPID_SUBJECT, origin: process.env.ADMIN_PUBLIC_ORIGIN };
  try {
    process.env.VAPID_SUBJECT = 'mailto:boss@example.com';
    process.env.ADMIN_PUBLIC_ORIGIN = 'https://banya.example.com/admin';
    assert.equal(vapidSubject(), 'mailto:boss@example.com');
    delete process.env.VAPID_SUBJECT;
    assert.equal(vapidSubject(), 'https://banya.example.com');
    process.env.ADMIN_PUBLIC_ORIGIN = 'http://banya.example.com';
    assert.equal(vapidSubject(), 'mailto:admin@localhost');
    process.env.ADMIN_PUBLIC_ORIGIN = 'not a url';
    assert.equal(vapidSubject(), 'mailto:admin@localhost');
  } finally {
    if (saved.subject === undefined) delete process.env.VAPID_SUBJECT; else process.env.VAPID_SUBJECT = saved.subject;
    if (saved.origin === undefined) delete process.env.ADMIN_PUBLIC_ORIGIN; else process.env.ADMIN_PUBLIC_ORIGIN = saved.origin;
  }
});

test('a worker can only unsubscribe their own push subscription', async () => {
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/shared-device', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } };
  await subscribeWorker('worker-a', sub, 'ua');
  await unsubscribeWorker(sub.endpoint, 'worker-b');
  assert.equal((await readJson('worker-push.json', [])).length, 1);
  await unsubscribeWorker(sub.endpoint, 'worker-a');
  assert.equal((await readJson('worker-push.json', [])).length, 0);
});

test('a hung job times out: the next run starts and the stale run cannot clear its flag', async () => {
  const state = globalThis.__banyaMoreScheduler;
  const releases = [];
  registerJob('hung-job', 1_000, () => new Promise((resolve) => releases.push(resolve)));
  const job = state.jobs.get('hung-job');
  const first = runJob(job);
  assert.equal(job.running, true);
  const warn = console.warn;
  console.warn = () => undefined;
  try {
    tick(job.lastRun + JOB_TIMEOUT_MS - 1);
    assert.equal(releases.length, 1);
    tick(job.lastRun + JOB_TIMEOUT_MS);
  } finally {
    console.warn = warn;
  }
  assert.equal(releases.length, 2);
  assert.equal(job.running, true);
  releases[0]();
  await first;
  assert.equal(job.running, true, 'stale run left the newer run running');
  releases[1]();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(job.running, false);
  state.jobs.delete('hung-job');
});

test('disabling, re-passwording or deleting a worker drops their push subscriptions', async () => {
  const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
  const worker = await createWorker({ login: 'petr', name: 'Пётр', password: 'password-1', permissions: { cleaning: true, kitchen: false } });
  const subs = () => readJson('worker-push.json', []).then((list) => list.filter((item) => item.workerId === worker.id).length);
  const subscribe = () => subscribeWorker(worker.id, { endpoint: `https://fcm.googleapis.com/fcm/send/${Math.random()}`, keys }, 'ua');

  await subscribe();
  await updateWorker(worker.id, { name: 'Пётр П.', permissions: { cleaning: true, kitchen: true } });
  assert.equal(await subs(), 1);
  await updateWorker(worker.id, { disabled: true });
  assert.equal(await subs(), 0);

  await updateWorker(worker.id, { disabled: false });
  await subscribe();
  await updateWorker(worker.id, { password: 'password-2' });
  assert.equal(await subs(), 0);

  await subscribe();
  assert.equal(await deleteWorker(worker.id), true);
  assert.equal(await subs(), 0);
});
