import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const originalCwd = process.cwd();
const tempDir = mkdtempSync(path.join(tmpdir(), 'banyamore-dispatch-'));
process.chdir(tempDir);
const { sendKitchenOrder, listDispatches, setDispatchStatus, kitchenDispatchOf } = await import('./kitchenDispatch.ts');
test.after(() => { process.chdir(originalCwd); rmSync(tempDir, { recursive: true, force: true }); });

const dish = (id, title, amount = 1) => ({ id, title, amount, is_kitchen: true });
const order = (id, services, extra = {}) => ({ id, staff_id: 3872281, datetime: '2026-12-15T03:00:00+10:00', kitchen_comment: 'без лука',
  services: [{ id: 20671398, title: 'Аренда 2 ч', amount: 1 }, ...services], ...extra });
const spy = () => { const calls = []; const notify = async (...args) => { calls.push(args); return { skipped: false, sent: 1, failed: 0 }; }; return { calls, notify }; };
const now = Date.parse('2026-12-14T12:00:00+10:00');

test('три позиции, добавленные по одной, уходят повару одним уведомлением', async () => {
  const { calls, notify } = spy();
  const result = await sendKitchenOrder(order(51, [dish(1, 'Шашлык 300г', 2), dish(2, 'Греческий салат'), dish(3, 'Чай травяной')]), 'Админ', now, notify);
  assert.equal(result.state, 'sent');
  assert.equal(calls.length, 1);
  const [permission, payload, dedupeKey] = calls[0];
  assert.equal(permission, 'kitchen');
  assert.match(payload.title, /МАЛАЯ БАНЯ/);
  assert.match(payload.body, /Дата: 15\.12/);
  assert.match(payload.body, /Готовность: 03:00/);
  assert.equal(payload.body.match(/ — \d+ шт\./g).length, 3);
  assert.match(payload.body, /Шашлык \(300 г\) — 2 шт\./);
  assert.equal(payload.url, '/worker?tab=kitchen&order=51&date=2026-12-15');
  assert.ok(dedupeKey.startsWith('kitchen-send:51:'));
  assert.doesNotMatch(payload.body, /₽/);
});

test('повторная отправка того же состава показывает статус и не шлёт второе уведомление', async () => {
  const { calls, notify } = spy();
  const result = await sendKitchenOrder(order(51, [dish(1, 'Шашлык 300г', 2), dish(2, 'Греческий салат'), dish(3, 'Чай травяной')]), 'Админ', now + 60_000, notify);
  assert.equal(result.state, 'already');
  assert.equal(result.order.sentAt, now);
  assert.equal(calls.length, 0);
});

test('изменённый состав отправляется заново', async () => {
  const { calls, notify } = spy();
  const result = await sendKitchenOrder(order(51, [dish(1, 'Шашлык 300г', 3)]), 'Админ', now + 120_000, notify);
  assert.equal(result.state, 'sent');
  assert.equal(calls.length, 1);
  assert.match(calls[0][1].body, /Шашлык \(300 г\) — 3 шт\./);
});

test('пустой заказ не отправляется', async () => {
  await assert.rejects(sendKitchenOrder(order(52, []), 'Админ', now, spy().notify), /нет позиций кухни/);
});

test('заказы по дате готовности, «Принять» и «Завершить» сохраняются', async () => {
  assert.deepEqual((await listDispatches('2026-12-15')).map((item) => item.recordId), [51]);
  assert.deepEqual(await listDispatches('2026-12-16'), []);
  assert.equal((await setDispatchStatus(51, 'accept', 'Повар')).status, 'accepted');
  assert.equal((await kitchenDispatchOf(51)).status, 'accepted');
  assert.equal((await setDispatchStatus(51, 'complete', 'Повар')).status, 'done');
  assert.equal((await setDispatchStatus(51, 'accept', 'Повар')).status, 'done');
  assert.equal((await kitchenDispatchOf(51)).doneBy, 'Повар');
  assert.equal(await setDispatchStatus(99, 'accept', 'Повар'), null);
});

test('опрос YCLIENTS не шлёт повару push на новые и изменённые позиции, только отмену или перенос отправленного заказа', async () => {
  const { shouldPushKitchenEvent } = await import('./kitchenDispatch.ts');
  const sent = new Set([51]);
  const event = (kind, recordId = 51) => ({ kind, recordId, silent: false });
  assert.equal(shouldPushKitchenEvent(event('new'), sent), false);
  assert.equal(shouldPushKitchenEvent(event('changed'), sent), false);
  assert.equal(shouldPushKitchenEvent(event('cancelled'), sent), true);
  assert.equal(shouldPushKitchenEvent(event('moved'), sent), true);
  assert.equal(shouldPushKitchenEvent(event('cancelled', 77), sent), false);
  assert.equal(shouldPushKitchenEvent({ ...event('cancelled'), silent: true }, sent), false);
});

test('возврат к прежнему составу (A → B → A) снова уведомляет повара', async () => {
  const { calls, notify } = spy();
  const a = [dish(1, 'Шашлык 300г', 2)];
  const b = [dish(1, 'Шашлык 300г', 2), dish(4, 'Пиво светлое')];
  for (const [index, items] of [a, b, a].entries()) {
    assert.equal((await sendKitchenOrder(order(60, items), 'Админ', now + index * 60_000, notify)).state, 'sent');
  }
  assert.equal(new Set(calls.map((call) => call[2])).size, 3);
});

test('недоставленное уведомление не считается отправленным и повторяется', async () => {
  const calls = [];
  const fail = async (...args) => { calls.push(args); return { skipped: false, sent: 0, failed: 0 }; };
  const first = await sendKitchenOrder(order(61, [dish(1, 'Шашлык 300г')]), 'Админ', now, fail);
  assert.equal(first.delivered, false);
  const retry = await sendKitchenOrder(order(61, [dish(1, 'Шашлык 300г')]), 'Админ', now + 60_000, spy().notify);
  assert.equal(retry.state, 'sent');
  assert.equal(retry.delivered, true);
  assert.equal(calls.length, 1);
});

test('предстоящие заказы сверяются с записями: отменённые и перенесённые на другой день скрыты, время — живое', async () => {
  const { liveDispatches } = await import('./kitchenDispatch.ts');
  const base = { bathTitle: 'Малая баня', date: '2026-12-15', items: [], signature: 's', sentAt: now, sentBy: 'А', status: 'sent' };
  const orders = [70, 71, 72, 73].map((recordId) => ({ ...base, recordId, readyAt: Date.parse('2026-12-15T03:00:00+10:00') }));
  const records = [
    { id: 70, datetime: '2026-12-15T05:00:00+10:00' },
    { id: 71, datetime: '2026-12-15T03:00:00+10:00', deleted: true },
    { id: 72, datetime: '2026-12-16T03:00:00+10:00' },
  ];
  const live = liveDispatches(orders, records);
  assert.deepEqual(live.map((order) => order.recordId), [70]);
  assert.equal(live[0].readyAt, Date.parse('2026-12-15T05:00:00+10:00'));
});

test('проблема с заказом: push только аккаунтам роли admin, ссылка на карточку в админке', async () => {
  const { adminKeys, adminKitchenOrderUrl, kitchenProblemNotice } = await import('./kitchenDispatch.ts');
  const staff = [
    { key: 'admin:anna', login: 'anna', role: 'admin', name: 'Анна' },
    { key: 'admin:boss', login: 'boss', role: 'owner', name: 'Владелец' },
    { key: 'admin:dir', login: 'dir', role: 'director', name: 'Директор' },
    { key: 'w-1', login: 'cook', role: 'worker', name: 'Повар' },
    { key: 'admin:oleg', login: 'oleg', role: 'admin', name: 'Олег' },
  ];
  assert.deepEqual(adminKeys(staff), ['admin:anna', 'admin:oleg']);
  assert.equal(adminKitchenOrderUrl({ recordId: 51, date: '2026-12-15' }), '/admin/kitchen?order=51&date=2026-12-15');
  const notice = kitchenProblemNotice({ recordId: 51, bathTitle: 'Малая баня', date: '2026-12-15' });
  assert.equal(notice.title, 'Проблема с заказом №51');
  assert.equal(notice.body, 'Малая баня. Откройте карточку заказа.');
  assert.equal(notice.url, '/admin/kitchen?order=51&date=2026-12-15');
});
