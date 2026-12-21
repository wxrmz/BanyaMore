import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const originalCwd = process.cwd();
const tempDir = mkdtempSync(path.join(tmpdir(), 'banya-worker-'));
process.chdir(tempDir);

const { bookingEndMs, workWindow, clock } = await import('./workerRecords.ts');
const {
  computeCleaningTasks, reconcileCleaning, cleaningNotifications, toCleaningDto, parseCleaningSettings, cleaningForRole,
  DEFAULT_CLEANING_SETTINGS, applyCleaningAction, updateCleaningStore, listCleaningTasks, formatMinutes,
} = await import('./cleaning.ts');
const { parseDishTitle, kitchenItemsOf, diffKitchen, toKitchenDto, kitchenNotice, safeComment } = await import('./kitchen.ts');

test.after(() => {
  process.chdir(originalCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const BIG1 = 3873893;
const at = (hhmm, date = '2026-12-05') => Date.parse(`${date}T${hhmm}:00+10:00`);
const now = at('12:00');
const window = workWindow(now);
const settings = DEFAULT_CLEANING_SETTINGS;
const record = (id, start, hours, extra = {}) => ({
  id, staff_id: BIG1, datetime: `2026-12-05T${start}:00+10:00`,
  seance_length: hours * 3600 + 1800, technical_break_duration: 1800, client: { id: id * 10 }, ...extra,
});

test('booking end = start + seance − technical break; work window is 06:00 → 06:00', () => {
  assert.equal(bookingEndMs(record(1, '15:00', 3)), at('18:00'));
  assert.equal(window.workDate, '2026-12-05');
  assert.equal(workWindow(at('03:00', '2026-12-06')).workDate, '2026-12-05');
  assert.equal(clock(at('18:05')), '18:05');
});

test('cleaning tasks: next start, available minutes, urgent', () => {
  const tasks = computeCleaningTasks([record(2, '18:30', 2), record(1, '15:00', 3), record(3, '20:45', 1)], settings, window);
  assert.deepEqual(tasks.map((task) => [task.id, task.availableMinutes, task.urgent]), [
    ['big-1-1', 30, false],
    ['big-1-2', 15, true],
    ['big-1-3', null, false],
  ]);
  assert.equal(tasks[0].nextStart, at('18:30'));
  const others = computeCleaningTasks([record(1, '15:00', 3), record(2, '18:30', 2, { deleted: true })], settings, window);
  assert.equal(others.length, 1);
  assert.equal(others[0].nextStart, null);
});

test('back-to-back record of the same guest is an extension, not a cleaning', () => {
  const tasks = computeCleaningTasks([record(1, '15:00', 3), record(2, '18:00', 1, { client: { id: 10 } })], settings, window);
  assert.deepEqual(tasks.map((task) => task.id), ['big-1-2']);
});

test('extension moves the end: status kept, change reported once; deleted record drops the task', async () => {
  const store = { tasks: {} };
  reconcileCleaning(store, computeCleaningTasks([record(1, '15:00', 3), record(2, '20:00', 1)], settings, window), window, now);
  store.tasks['big-1-1'].status = 'in_progress';
  const changed = reconcileCleaning(store, computeCleaningTasks([record(1, '15:00', 4), record(2, '20:00', 1)], settings, window), window, now);
  assert.deepEqual(changed, ['big-1-1']);
  assert.equal(store.tasks['big-1-1'].status, 'in_progress');
  assert.equal(store.tasks['big-1-1'].bookingEnd, at('19:00'));
  assert.equal(toCleaningDto('big-1-1', store.tasks['big-1-1'], settings, now).previousEndClock, '18:00');
  const notices = cleaningNotifications(Object.entries(store.tasks), new Set(changed), settings, now);
  assert.ok(notices.some((notice) => notice.dedupeKey === `cleaning:changed:big-1-1:${at('19:00')}`));
  assert.deepEqual(reconcileCleaning(store, computeCleaningTasks([record(1, '15:00', 4)], settings, window), window, now), ['next:big-1-1']);
  assert.deepEqual(Object.keys(store.tasks), ['big-1-1']);
});

test('cleaning notifications: pre, release, urgent, overdue, nothing when done', () => {
  const entry = { bathId: 'big-1', bathTitle: 'Большая баня №1', bookingEnd: at('18:00'), nextStart: at('18:20'), status: 'waiting' };
  const kinds = (time, value = entry) => cleaningNotifications([['big-1-1', value]], new Set(), settings, time).map((n) => n.dedupeKey.split(':')[1]);
  assert.deepEqual(kinds(at('17:29')), ['urgent']);
  assert.deepEqual(kinds(at('17:30')), ['urgent', 'pre30']);
  assert.deepEqual(kinds(at('17:50')), ['urgent', 'pre15']);
  assert.deepEqual(kinds(at('18:01')), ['urgent', 'release']);
  assert.deepEqual(kinds(at('18:20')), ['urgent', 'release']);
  assert.deepEqual(kinds(at('18:20'), { ...entry, status: 'done' }), []);
  const relaxed = { ...entry, nextStart: null };
  assert.deepEqual(kinds(at('18:29'), relaxed), ['release']);
  assert.deepEqual(kinds(at('18:40'), relaxed), []);
  assert.equal(toCleaningDto('big-1-1', relaxed, settings, at('20:00')).overdue, false);
});

test('cleaning settings are bounded; action stores problem text ≤ 300 chars', async () => {
  assert.equal(typeof parseCleaningSettings({ durations: { 'big-1': 2 } }), 'string');
  assert.deepEqual(parseCleaningSettings({ durations: { 'big-1': 45, bogus: 1 } }), { durations: { 'big-1': 45 } });

  await updateCleaningStore((store) => {
    store.tasks['big-1-7'] = { bathId: 'big-1', bathTitle: 'Большая баня №1', bookingEnd: now, nextStart: null, status: 'waiting' };
  });
  const dto = await applyCleaningAction('big-1-7', 'problem', 'x'.repeat(400), 'Анна', now);
  assert.equal(dto.status, 'problem');
  assert.equal(dto.problem.length, 300);
  assert.equal(await applyCleaningAction('big-1-404', 'problem', 'x', 'Анна', now), null);
});

const KITCHEN = 20413518;
const kitchenRecord = (extra = {}) => ({
  id: 42, staff_id: 3873916, datetime: '2026-12-05T17:00:00+10:00', comment: 'лосось без специй, тел +7 914 123-45-67',
  last_change_date: '2026-12-05T11:58:00+10:00',
  services: [{ id: 20671296, title: 'Большая баня 2', amount: 1, cost: 9000 }, { id: KITCHEN, title: 'Стейк лосося 200г', amount: 2, cost: 1800 }],
  ...extra,
});

test('dish weight is parsed from the title', () => {
  assert.deepEqual(parseDishTitle('Картофель жаренный 200г'), { name: 'Картофель жаренный', weight: '200 г' });
  assert.deepEqual(parseDishTitle('Морс 0,5л'), { name: 'Морс', weight: '0,5 л' });
  assert.deepEqual(parseDishTitle('Шашлык (300 гр.)'), { name: 'Шашлык', weight: '300 г' });
  assert.deepEqual(parseDishTitle('Греческий салат'), { name: 'Греческий салат' });
  assert.deepEqual(kitchenItemsOf(kitchenRecord()), [{ key: `s:${KITCHEN}`, name: 'Стейк лосося', qty: 2, weight: '200 г' }]);
  assert.equal(safeComment('звонить +7 914 123-45-67'), 'звонить …');
});

test('kitchen diff: new, changed, cancelled by removal and by deletion', () => {
  const snapshots = { records: {} };
  const [created] = diffKitchen(snapshots, [kitchenRecord()], window, now);
  assert.equal(created.kind, 'new');
  assert.equal(created.bathTitle, 'Большая баня №2');
  assert.equal(created.at, at('11:58'));
  assert.equal(created.silent, false);
  assert.deepEqual(diffKitchen(snapshots, [kitchenRecord()], window, now + 60_000), []);

  const more = kitchenRecord({ services: [{ id: KITCHEN, title: 'Стейк лосося 200г', amount: 3 }, { id: 20413521, title: 'Греческий салат', amount: 1 }] });
  const [changed] = diffKitchen(snapshots, [more], window, now + 120_000);
  assert.equal(changed.kind, 'changed');
  assert.deepEqual(changed.changes.map((c) => [c.name, c.before, c.after]), [['Стейк лосося', 2, 3], ['Греческий салат', 0, 1]]);

  const [removed] = diffKitchen(snapshots, [kitchenRecord({ services: [] })], window, now + 180_000);
  assert.equal(removed.kind, 'cancelled');
  const [again] = diffKitchen(snapshots, [kitchenRecord()], window, now + 240_000);
  assert.equal(again.kind, 'new');
  const [gone] = diffKitchen(snapshots, [], window, now + 300_000);
  assert.equal(gone.kind, 'cancelled');
  assert.equal(new Set([created, changed, removed, again, gone].map((event) => event.id)).size, 5);
});

test('first run seeds old orders silently; DTO and push have no prices or phones', () => {
  const [seeded] = diffKitchen({ records: {} }, [kitchenRecord({ last_change_date: '2026-12-05T10:00:00+10:00' })], window, now, { firstRun: true });
  assert.equal(seeded.silent, true);
  const [fresh] = diffKitchen({ records: {} }, [kitchenRecord()], window, now, { firstRun: true });
  assert.equal(fresh.silent, false);

  const dto = JSON.stringify(toKitchenDto(fresh));
  const notice = kitchenNotice(fresh);
  for (const text of [dto, notice.body]) {
    assert.doesNotMatch(text, /cost|price|amount|1800|9000|914/);
  }
  assert.equal(notice.title, 'НОВЫЙ ЗАКАЗ — БОЛЬШАЯ БАНЯ №2');
  assert.match(notice.body, /Стейк лосося \(200 г\) — 2 шт\./);
  assert.match(notice.body, /Комментарий: лосось без специй/);
  assert.doesNotMatch(notice.body, /Приготовить/);
});

test('slot label: hours from 120 min, unlimited without a next booking today', () => {
  assert.equal(formatMinutes(30), '30 минут');
  assert.equal(formatMinutes(119), '119 минут');
  assert.equal(formatMinutes(150), '2 ч 30 мин');
  assert.equal(formatMinutes(900), '15 ч');
  const entry = { bathId: 'big-1', bathTitle: 'Большая баня №1', bookingEnd: at('06:30'), nextStart: at('21:30'), status: 'waiting' };
  assert.equal(toCleaningDto('big-1-1', entry, settings, now).availableLabel, '15 ч');
  assert.equal(toCleaningDto('big-1-1', { ...entry, nextStart: at('06:45') }, settings, now).availableLabel, '15 мин');
  assert.equal(toCleaningDto('big-1-1', { ...entry, nextStart: null }, settings, now).availableLabel, 'Не ограничено');
  const [notice] = cleaningNotifications([['big-1-1', entry]], new Set(), settings, at('06:20'));
  assert.match(notice.body, /Время для уборки: 15 ч\./);
});

test('midnight crossing; next work day does not bound the slot; extension inside the technical break', () => {
  const night = { ...record(1, '22:00', 3) };
  const tomorrow = { ...record(2, '10:00', 2), datetime: '2026-12-06T10:00:00+10:00' };
  const [task] = computeCleaningTasks([night, tomorrow], settings, window);
  assert.equal(task.bookingEnd, at('01:00', '2026-12-06'));
  assert.equal(task.nextStart, null);
  const early = { ...record(3, '02:00', 1), datetime: '2026-12-06T02:00:00+10:00' };
  assert.equal(computeCleaningTasks([night, early], settings, window)[0].availableMinutes, 60);
  const ext = computeCleaningTasks([record(1, '15:00', 3), record(2, '18:15', 1, { client: { id: 10 } })], settings, window);
  assert.deepEqual(ext.map((t) => t.id), ['big-1-2']);
  const later = computeCleaningTasks([record(1, '15:00', 3), record(2, '19:00', 1, { client: { id: 10 } })], settings, window);
  assert.deepEqual(later.map((t) => t.id), ['big-1-1', 'big-1-2']);
});

test('transfer to another bath replaces the task; record moved to another day drops it', () => {
  const store = { tasks: {} };
  reconcileCleaning(store, computeCleaningTasks([record(1, '15:00', 3)], settings, window), window, now);
  reconcileCleaning(store, computeCleaningTasks([record(1, '15:00', 3, { staff_id: 3873916 })], settings, window), window, now);
  assert.deepEqual(Object.keys(store.tasks), ['big-2-1']);
  assert.equal(store.tasks['big-2-1'].status, 'waiting');
  reconcileCleaning(store, computeCleaningTasks([{ ...record(1, '15:00', 3), datetime: '2026-12-07T15:00:00+10:00' }], settings, window), window, now);
  assert.deepEqual(Object.keys(store.tasks), []);
});

test('list hides tasks whose next guests arrived over an hour ago, except problems', async () => {
  await updateCleaningStore((store) => {
    store.tasks = {
      'big-1-21': { bathId: 'big-1', bathTitle: 'Большая баня №1', bookingEnd: at('09:00'), nextStart: at('10:00'), status: 'waiting' },
      'big-1-22': { bathId: 'big-1', bathTitle: 'Большая баня №1', bookingEnd: at('09:30'), nextStart: at('10:00'), status: 'problem', problem: 'нет воды' },
      'big-1-23': { bathId: 'big-1', bathTitle: 'Большая баня №1', bookingEnd: at('10:30'), nextStart: at('11:30'), status: 'waiting' },
      'big-1-24': { bathId: 'big-1', bathTitle: 'Большая баня №1', bookingEnd: at('10:45'), nextStart: null, status: 'waiting' },
    };
  });
  const { tasks } = await listCleaningTasks(window, now);
  assert.deepEqual(tasks.map((t) => t.id), ['big-1-22', 'big-1-23', 'big-1-24']);
});

test('kitchen: record moved to tomorrow reads as moved, not cancelled; comment strips email and money', () => {
  const snapshots = { records: {} };
  diffKitchen(snapshots, [kitchenRecord()], window, now);
  const [moved] = diffKitchen(snapshots, [kitchenRecord({ datetime: '2026-12-06T12:00:00+10:00' })], window, now + 60_000);
  assert.equal(moved.kind, 'moved');
  assert.equal(moved.movedTo, '06.12 в 12:00');
  const notice = kitchenNotice(moved);
  assert.equal(notice.title, 'ЗАКАЗ ПЕРЕНЕСЁН — БОЛЬШАЯ БАНЯ №2');
  assert.match(notice.body, /Перенесён на: 06\.12 в 12:00/);
  assert.equal(toKitchenDto(moved).movedTo, '06.12 в 12:00');
  assert.deepEqual(diffKitchen(snapshots, [kitchenRecord({ datetime: '2026-12-06T12:00:00+10:00' })], window, now + 120_000), []);
  const [back] = diffKitchen(snapshots, [kitchenRecord()], window, now + 180_000);
  assert.equal(back.kind, 'new');
  const [deleted] = diffKitchen(snapshots, [kitchenRecord({ deleted: true })], window, now + 240_000);
  assert.equal(deleted.kind, 'cancelled');

  assert.equal(safeComment('пишите ivan@mail.ru, предоплата 5 000 руб, остаток 2000р.'), 'пишите … предоплата …, остаток …');
  assert.equal(safeComment('2 ролла, 3 рыбы'), '2 ролла, 3 рыбы');
});

test('next booking moved ≥ 5 min: «Время уборки изменилось» once per new next start', () => {
  const store = { tasks: {} };
  reconcileCleaning(store, computeCleaningTasks([record(1, '15:00', 3), record(2, '20:00', 1)], settings, window), window, now);
  const small = reconcileCleaning(store, computeCleaningTasks([record(1, '15:00', 3), { ...record(2, '20:00', 1), datetime: '2026-12-05T20:03:00+10:00' }], settings, window), window, now);
  assert.ok(!small.includes('next:big-1-1'));
  const changed = reconcileCleaning(store, computeCleaningTasks([record(1, '15:00', 3), record(2, '19:00', 1)], settings, window), window, now);
  assert.deepEqual(changed, ['next:big-1-1', 'big-1-2']);
  const notices = cleaningNotifications([['big-1-1', store.tasks['big-1-1']]], new Set(changed), settings, now);
  assert.deepEqual(notices.map((n) => n.dedupeKey), [`cleaning:next:big-1-1:${at('18:00')}:${at('19:00')}`]);
  assert.match(notices[0].body, /Следующее бронирование: 19:00\. Время для уборки: 60 минут/);
  assert.equal(cleaningNotifications([['big-1-1', { ...store.tasks['big-1-1'], status: 'done' }]], new Set(changed), settings, now).length, 0);
  assert.equal(cleaningNotifications([['big-1-1', store.tasks['big-1-1']]], new Set(changed), settings, at('19:00')).filter((n) => n.dedupeKey.startsWith('cleaning:next')).length, 0);
});

test('cleaning reminders 30 and 15 minutes before start, recalculated after a move', () => {
  const entry = { bathId: 'big-1', bathTitle: 'Большая баня №1', bookingEnd: at('18:00'), nextStart: null, status: 'waiting' };
  const keys = (time, value = entry) => cleaningNotifications([['big-1-1', value]], new Set(), settings, time)
    .filter((n) => n.dedupeKey.startsWith('cleaning:pre')).map((n) => n.dedupeKey);
  const first = [...keys(at('17:30')), ...keys(at('17:44')), ...keys(at('17:45')), ...keys(at('17:59'))];
  assert.equal(new Set(first).size, 2);
  assert.deepEqual([...new Set(first)].map((key) => key.split(':')[1]), ['pre30', 'pre15']);
  const moved = { ...entry, bookingEnd: at('19:00') };
  assert.deepEqual(keys(at('18:30'), moved).map((key) => key.split(':')[1]), ['pre30']);
  assert.ok(!first.includes(keys(at('18:30'), moved)[0]));
  assert.deepEqual(keys(at('18:30')), []);
});

test('worker role does not see problem text in cleaning tasks and history', () => {
  const task = { id: 'big-1-1', status: 'problem', problem: 'Сломан кран', updatedBy: 'Иван' };
  assert.deepEqual(cleaningForRole([task], 'worker')[0], { ...task, problem: null, updatedBy: null });
  assert.equal(cleaningForRole([task], 'admin')[0].problem, 'Сломан кран');
  const history = [{ id: 'h', events: [{ action: 'problem', by: 'Иван', at: 1, text: 'Сломан кран' }] }];
  assert.equal(cleaningForRole(history, 'worker')[0].events[0].text, undefined);
});
