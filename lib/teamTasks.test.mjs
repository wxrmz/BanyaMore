import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const originalCwd = process.cwd();
const tempDir = mkdtempSync(path.join(tmpdir(), 'banya-tasks-'));
process.chdir(tempDir);

const ENV_KEYS = ['ADMIN_ADMIN_LOGIN', 'ADMIN_ADMIN_PASSWORD', 'ADMIN_ADMIN_NAME', 'ADMIN_OWNER_LOGIN', 'ADMIN_OWNER_PASSWORD',
  'ADMIN_DIRECTOR_LOGIN', 'ADMIN_DIRECTOR_PASSWORD', 'ADMIN_COPY_LOGIN', 'ADMIN_COPY_PASSWORD', 'ADMIN_USERS_JSON', 'ADMIN_SESSION_SECRET'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
for (const key of ENV_KEYS) delete process.env[key];
Object.assign(process.env, {
  ADMIN_SESSION_SECRET: 'test-secret',
  ADMIN_ADMIN_LOGIN: 'maria', ADMIN_ADMIN_PASSWORD: 'admin-pass-1', ADMIN_ADMIN_NAME: 'Мария',
  ADMIN_OWNER_LOGIN: 'oleg', ADMIN_OWNER_PASSWORD: 'owner-pass-1',
});

const { createTask, assignTask, markProblem, completeTask, visibleTasks, listTasks, taskForViewer, addReminder, removeReminder, dueReminders, markRemindersSent, taskToNudge } = await import('./teamTasks.ts');
const { createWorker } = await import('./workers.ts');

test.after(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  process.chdir(originalCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const owner = { key: 'admin:oleg', login: 'oleg', role: 'owner', name: 'Олег' };
const director = { key: 'admin:boss', login: 'boss', role: 'director', name: 'Директор' };
const admin = { key: 'admin:maria', login: 'maria', role: 'admin', name: 'Мария' };

test('owner → admin → worker lifecycle with visibility and permissions', async () => {
  const ivanW = await createWorker({ login: 'ivan', name: 'Иван', password: 'worker-pass', permissions: { cleaning: true, kitchen: false } });
  const petrW = await createWorker({ login: 'petr', name: 'Пётр', password: 'worker-pass', permissions: { cleaning: true, kitchen: false } });
  const ivan = { key: ivanW.id, login: 'ivan', role: 'worker', name: 'Иван' };
  const petr = { key: petrW.id, login: 'petr', role: 'worker', name: 'Пётр' };
  const view = async (viewer) => visibleTasks(viewer, await listTasks());

  const task = await createTask(owner, { toAdmin: 'maria', title: 'Проверить запас полотенец', description: 'Большая баня №1' });
  assert.equal(task.status, 'new');
  assert.deepEqual((await view(admin)).active.map((t) => t.id), [task.id]);
  assert.deepEqual((await view(ivan)).active, []);
  assert.deepEqual((await view(owner)).active.map((t) => t.id), [task.id]);
  assert.deepEqual((await view(director)).active, []);

  await assert.rejects(assignTask(ivan, task.id, ivan.key), (error) => error.status === 403);
  await assert.rejects(completeTask(ivan, task.id), (error) => error.status === 403);
  await assert.rejects(markProblem(ivan, task.id, 'x'), (error) => error.status === 403);
  await assert.rejects(assignTask(owner, task.id, ivan.key), (error) => error.status === 403);
  await assert.rejects(createTask(admin, { toAdmin: 'maria', title: 'x', description: '' }), (error) => error.status === 400);
  await assert.rejects(createTask(ivan, { personal: true, title: 'x', description: '' }), (error) => error.status === 403);
  await assert.rejects(createTask(owner, { toAdmin: 'maria', title: 'я'.repeat(121), description: '' }), (error) => error.status === 400);
  await assert.rejects(createTask(owner, { toAdmin: 'oleg', title: 'x', description: '' }), (error) => error.status === 400);
  await createTask(director, { toAdmin: 'maria', title: 'я'.repeat(120), description: '' });

  const assigned = await assignTask(admin, task.id, ivan.key, 1000);
  assert.equal(assigned.assigneeName, 'Иван');
  assert.equal(assigned.assignedBy, 'Мария');
  assert.deepEqual((await view(ivan)).active.map((t) => t.id), [task.id]);
  assert.deepEqual((await view(petr)).active, []);

  await markProblem(admin, task.id, 'Нет ключа от склада', 2000);
  const withProblem = (await view(ivan)).active[0];
  assert.equal(withProblem.problem.reason, 'Нет ключа от склада');
  assert.equal(withProblem.status, 'assigned');

  await completeTask(admin, task.id, 3000);
  for (const viewer of [admin, ivan]) {
    const { active, history } = await view(viewer);
    assert.equal(active.some((t) => t.id === task.id), false);
    const done = history.find((t) => t.id === task.id);
    assert.equal(done.doneAt, 3000);
    assert.equal(done.problem.reason, 'Нет ключа от склада');
  }
  assert.deepEqual((await view(petr)).history, []);
  await assert.rejects(completeTask(admin, task.id), (error) => error.status === 400);
  await assert.rejects(assignTask(admin, task.id, petr.key), (error) => error.status === 400);
});

test('taskForViewer: workers get no admin logins (toAdmin, createdBy.key); admins and owners get the task as stored', async () => {
  const task = await createTask(director, { toAdmin: 'maria', title: 'Окна', description: '' });
  const forWorker = taskForViewer(task, { role: 'worker' });
  assert.equal('toAdmin' in forWorker, false);
  assert.deepEqual(forWorker.createdBy, { name: 'Директор', role: 'director' });
  assert.equal(JSON.stringify(forWorker).includes('admin:'), false);
  assert.equal(taskForViewer(task, admin), task);
  assert.equal(taskForViewer(task, owner), task);
});

test('admin: own tasks only for themself, worker tasks straight away, reminders until done', async () => {
  const sashaW = await createWorker({ login: 'sasha', name: 'Саша', password: 'worker-pass', permissions: { cleaning: true, kitchen: false } });
  const sasha = { key: sashaW.id, login: 'sasha', role: 'worker', name: 'Саша' };
  const otherAdmin = { key: 'admin:olga', login: 'olga', role: 'admin', name: 'Ольга' };
  const view = async (viewer) => visibleTasks(viewer, await listTasks());
  const now = 1_000_000;

  const own = await createTask(admin, { personal: true, title: 'Позвонить поставщику', description: '' }, now);
  assert.equal(own.kind, 'personal');
  assert.deepEqual((await view(admin)).personal.active.map((t) => t.id), [own.id]);
  assert.equal((await view(admin)).active.some((t) => t.id === own.id), false);
  assert.deepEqual((await view(otherAdmin)).personal.active, []);
  assert.equal((await view(otherAdmin)).active.some((t) => t.id === own.id), false);
  assert.equal((await view(owner)).active.some((t) => t.id === own.id), false);
  await assert.rejects(completeTask(otherAdmin, own.id), (error) => error.status === 403);
  await assert.rejects(addReminder(otherAdmin, own.id, now + 60_000, now), (error) => error.status === 403);
  await assert.rejects(assignTask(admin, own.id, sasha.key), (error) => error.status === 400);
  await assert.rejects(taskToNudge(admin, own.id), (error) => error.status === 400);

  await addReminder(admin, own.id, now + 60_000, now);
  const two = await addReminder(admin, own.id, now + 120_000, now);
  assert.deepEqual(two.reminders.map((r) => r.at), [now + 60_000, now + 120_000]);
  await assert.rejects(addReminder(admin, own.id, now - 1, now), (error) => error.status === 400);
  await assert.rejects(addReminder(admin, own.id, now + 60_000, now), (error) => error.status === 400);
  await assert.rejects(addReminder(admin, own.id, now + 400 * 86_400_000, now), (error) => error.status === 400);

  let due = dueReminders(await listTasks(), now + 90_000).filter((item) => item.task.id === own.id);
  assert.deepEqual(due.map((item) => [item.to, item.reminder.at]), [['admin:maria', now + 60_000]]);
  await markRemindersSent(due.map((item) => ({ taskId: own.id, reminderId: item.reminder.id })), now + 90_000);
  assert.equal(dueReminders(await listTasks(), now + 90_000).some((item) => item.task.id === own.id), false);

  const forSasha = await createTask(admin, { workerId: sasha.key, title: 'Разобрать склад', description: '' }, now);
  assert.equal(forSasha.status, 'assigned');
  assert.equal(forSasha.assigneeName, 'Саша');
  const r = await addReminder(admin, forSasha.id, now + 60_000, now);
  assert.equal(taskForViewer(r, sasha).reminders, undefined);
  assert.deepEqual((await view(sasha)).active.map((t) => t.id), [forSasha.id]);
  assert.equal((await taskToNudge(admin, forSasha.id)).assignee, sasha.key);
  assert.equal(dueReminders(await listTasks(), now + 60_000).find((item) => item.task.id === forSasha.id).to, sasha.key);
  const removed = await removeReminder(admin, forSasha.id, r.reminders[0].id);
  assert.deepEqual(removed.reminders, []);

  const done = await completeTask(admin, own.id, now + 200_000);
  assert.deepEqual(done.reminders.map((item) => item.at), [now + 60_000]);
  assert.deepEqual((await view(admin)).personal.history.map((t) => t.id), [own.id]);
  assert.equal(dueReminders(await listTasks(), now + 999_999).some((item) => item.task.id === own.id), false);
  await assert.rejects(addReminder(admin, own.id, now + 300_000, now), (error) => error.status === 400);
});
