import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const originalCwd = process.cwd();
const tempDir = mkdtempSync(path.join(tmpdir(), 'banya-staff-'));
process.chdir(tempDir);

const ENV_KEYS = [
  'ADMIN_ADMIN_LOGIN', 'ADMIN_ADMIN_PASSWORD', 'ADMIN_ADMIN_NAME',
  'ADMIN_OWNER_LOGIN', 'ADMIN_OWNER_PASSWORD', 'ADMIN_OWNER_NAME',
  'ADMIN_DIRECTOR_LOGIN', 'ADMIN_DIRECTOR_PASSWORD', 'ADMIN_DIRECTOR_NAME',
  'ADMIN_COPY_LOGIN', 'ADMIN_COPY_PASSWORD', 'ADMIN_COPY_NAME',
  'ADMIN_USERS_JSON', 'ADMIN_SESSION_SECRET',
];
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

const setEnv = (values) => {
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, { ADMIN_SESSION_SECRET: 'test-secret' }, values);
};

const { adminAccountsPublic, staffNameOf } = await import('./adminAccounts.ts');
const { listStaff, notifyKeys } = await import('./workerPush.ts');
const { createWorker, updateWorker } = await import('./workers.ts');

test.after(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  process.chdir(originalCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

test('adminAccountsPublic: env accounts in config order, names with login fallback, no passwords', () => {
  setEnv({
    ADMIN_OWNER_LOGIN: 'oleg', ADMIN_OWNER_PASSWORD: 'owner-pass-1', ADMIN_OWNER_NAME: 'Олег',
    ADMIN_ADMIN_LOGIN: 'maria', ADMIN_ADMIN_PASSWORD: 'admin-pass-1',
  });
  const accounts = adminAccountsPublic();
  assert.deepEqual(accounts, [
    { login: 'maria', role: 'admin', name: 'maria' },
    { login: 'oleg', role: 'owner', name: 'Олег' },
  ]);
  for (const account of accounts) assert.equal('password' in account, false);
  assert.equal(JSON.stringify(accounts).includes('pass-1'), false);
});

test('adminAccountsPublic: name from ADMIN_USERS_JSON, cleaned and bounded to 60 chars', () => {
  setEnv({
    ADMIN_USERS_JSON: JSON.stringify([
      { login: 'ivan2', password: 'x-secret-password', role: 'admin', name: 'Иван' },
      { login: 'petr', password: 'y-secret-password', role: 'director', name: `  Пётр\n${'я'.repeat(80)}` },
      { login: 'nameless', password: 'z-secret-password', role: 'copy', name: 42 },
    ]),
  });
  const accounts = adminAccountsPublic();
  assert.deepEqual(accounts[0], { login: 'ivan2', role: 'admin', name: 'Иван' });
  assert.equal(accounts[1].name.length, 60);
  assert.ok(accounts[1].name.startsWith('Пётр я'));
  assert.equal(accounts[2].name, 'nameless');
  assert.equal(JSON.stringify(accounts).includes('secret'), false);
});

test('adminAccountsPublic: broken config → empty list, no throw', () => {
  setEnv({ ADMIN_USERS_JSON: '{not json' });
  assert.deepEqual(adminAccountsPublic(), []);
});

test('listStaff: admin/owner/director env accounts + enabled workers; staffNameOf', async () => {
  setEnv({
    ADMIN_ADMIN_LOGIN: 'maria', ADMIN_ADMIN_PASSWORD: 'admin-pass-1',
    ADMIN_OWNER_LOGIN: 'oleg', ADMIN_OWNER_PASSWORD: 'owner-pass-1', ADMIN_OWNER_NAME: 'Олег',
    ADMIN_COPY_LOGIN: 'copy', ADMIN_COPY_PASSWORD: 'copy-pass-12',
  });
  const olga = await createWorker({ login: 'olga', name: 'Ольга', password: 'worker-pass', permissions: { cleaning: true, kitchen: false } });
  const off = await createWorker({ login: 'gone', name: 'Уволен', password: 'worker-pass', permissions: { cleaning: true, kitchen: true } });
  await updateWorker(off.id, { disabled: true });

  const staff = await listStaff();
  assert.deepEqual(staff, [
    { key: 'admin:maria', login: 'maria', role: 'admin', name: 'maria' },
    { key: 'admin:oleg', login: 'oleg', role: 'owner', name: 'Олег' },
    { key: olga.id, login: 'olga', role: 'worker', name: 'Ольга' },
  ]);

  assert.equal(staffNameOf({ login: 'oleg', role: 'owner' }), 'Олег');
  assert.equal(staffNameOf({ login: 'maria', role: 'admin' }), 'maria');
  assert.equal(staffNameOf({ login: 'olga', role: 'worker', workerId: olga.id, name: 'Ольга' }), 'Ольга');
  assert.equal(staffNameOf({ login: 'unknown', role: 'admin' }), 'unknown');
});

test('notifyKeys: no subscriptions → nothing sent; dedupe key skips the repeat', async () => {
  const first = await notifyKeys(['admin:maria'], { title: 'T', body: 'B' }, 'staff-test-1', { category: 'chat' });
  assert.deepEqual(first, { skipped: false, sent: 0, failed: 0 });
  const again = await notifyKeys(['admin:maria'], { title: 'T', body: 'B' }, 'staff-test-1');
  assert.deepEqual(again, { skipped: true, sent: 0, failed: 0 });
});

test('notifyKeys: only subscriptions of known, enabled keys are targeted', async () => {
  const { readJson, updateJson } = await import('./jsonStore.ts');
  const on = await createWorker({ login: 'kolya', name: 'Коля', password: 'worker-pass', permissions: { cleaning: true, kitchen: false } });
  const off = await createWorker({ login: 'off2', name: 'Выкл', password: 'worker-pass', permissions: { cleaning: true, kitchen: false } });
  await updateWorker(off.id, { disabled: true });
  const record = (workerId) => ({ workerId, subscription: { endpoint: `local:${workerId}`, keys: { p256dh: 'x', auth: 'y' } }, createdAt: '', userAgent: '' });
  await updateJson('worker-push.json', [], (list) => { list.splice(0, list.length, record(on.id), record(off.id), record('admin:maria')); });

  const result = await notifyKeys([on.id, off.id, 'admin:nobody', 'ghost'], { title: 'T', body: 'B' }, 'staff-filter-1');
  assert.deepEqual(result, { skipped: false, sent: 0, failed: 1 });
  assert.deepEqual((await readJson('worker-push.json', [])).map((item) => item.workerId).sort(), [off.id, 'admin:maria'].sort());
});
