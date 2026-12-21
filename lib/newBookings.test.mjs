import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bookingNotice, detectNewBookings, markSeen } from './newBookings.ts';
import { workerBusyByBath } from './yclientsJournal.ts';
import { bathDefinitions } from './yclientsConfig.ts';

const originalCwd = process.cwd();
const tempDir = mkdtempSync(path.join(tmpdir(), 'banya-new-bookings-'));
process.chdir(tempDir);
after(() => { process.chdir(originalCwd); rmSync(tempDir, { recursive: true, force: true }); });

const small = bathDefinitions[0];
const big = bathDefinitions[1];
const record = (id, datetime, extra = {}) => ({
  id, staff_id: small.staffId, datetime, attendance: 0, seance_length: 2 * 3600 + 1800, technical_break_duration: 1800, ...extra,
});
const now = Date.parse('2026-12-15T12:00:00+10:00');
const empty = { baseline: false, ids: {} };

test('new bookings: the first run is a baseline without notices', () => {
  const { store, fresh } = detectNewBookings(empty, [record(1, '2026-12-15T18:00:00+10:00'), record(2, '2026-12-20T10:00:00+10:00')], now);
  assert.deepEqual(fresh, []);
  assert.equal(store.baseline, true);
  assert.deepEqual(Object.keys(store.ids).sort(), ['1', '2']);
});

test('new bookings: a repeated sync of the same new booking gives one notice', () => {
  const first = detectNewBookings(empty, [record(1, '2026-12-15T18:00:00+10:00')], now);
  const records = [record(1, '2026-12-15T18:00:00+10:00'), record(5, '2026-12-16T20:00:00+10:00', { staff_id: big.staffId })];
  const second = detectNewBookings(first.store, records, now + 60_000);
  assert.equal(second.fresh.length, 1);
  assert.deepEqual(second.fresh[0], {
    recordId: 5, bathTitle: big.title, start: Date.parse('2026-12-16T20:00:00+10:00'), end: Date.parse('2026-12-16T22:00:00+10:00'),
  });
  const third = detectNewBookings(JSON.parse(JSON.stringify(second.store)), records, now + 120_000);
  assert.deepEqual(third.fresh, []);
});

test('new bookings: a booking first seen on the horizon-edge day is silent, one created for tomorrow is pushed', () => {
  const { store } = detectNewBookings(empty, [], now);
  const { store: next, fresh } = detectNewBookings(store, [
    record(20, '2027-02-12T10:00:00+10:00'),
    record(21, '2026-12-16T18:00:00+10:00'),
  ], now);
  assert.deepEqual(fresh.map((item) => item.recordId), [21]);
  assert.equal(next.ids[20], 0);
  assert.equal(next.ids[21], now);
  assert.equal(detectNewBookings(store, [record(22, '2027-02-11T10:00:00+10:00')], now).fresh.length, 1);
});

test('new bookings: deleted, no-show, cafe and past records are skipped', () => {
  const { store } = detectNewBookings(empty, [], now);
  const { fresh } = detectNewBookings(store, [
    record(10, '2026-12-16T10:00:00+10:00', { deleted: true }),
    record(11, '2026-12-16T12:00:00+10:00', { attendance: -1 }),
    record(12, '2026-12-16T12:00:00+10:00', { staff_id: 999999 }),
    record(13, '2026-12-15T05:00:00+10:00'),
  ], now);
  assert.deepEqual(fresh, []);
});

test('new bookings: absent ids older than three days are dropped', () => {
  const store = { baseline: true, ids: { 1: now - 4 * 86_400_000, 2: now - 86_400_000, 3: now - 10 * 86_400_000 } };
  const next = detectNewBookings(store, [record(3, '2026-12-16T10:00:00+10:00')], now).store;
  assert.deepEqual(Object.keys(next.ids).sort(), ['2', '3']);
});

test('new bookings: push text and link to today / tomorrow', () => {
  const at = (iso, hours = 2) => ({ recordId: 7, bathTitle: small.title, start: Date.parse(iso), end: Date.parse(iso) + hours * 3_600_000 });
  const today = bookingNotice(at('2026-12-16T01:00:00+10:00'), now);
  assert.deepEqual(today, { title: `Новая бронь · ${small.title}`, body: '16.12 01:00–03:00 (Владивосток)', url: '/worker?tab=schedule&day=today' });
  assert.equal(bookingNotice(at('2026-12-16T18:00:00+10:00'), now).url, '/worker?tab=schedule&day=tomorrow');
  assert.equal(bookingNotice(at('2026-12-20T18:00:00+10:00'), now).url, '/worker?tab=schedule&day=today');
});

test('new bookings: markSeen returns only ids the viewer has not seen', async () => {
  assert.deepEqual(await markSeen('w1', [1, 2]), [1, 2]);
  assert.deepEqual(await markSeen('w1', [2, 3]), [3]);
  assert.deepEqual(await markSeen('w2', [2]), [2]);
  assert.deepEqual(await markSeen('w1', []), []);
});

test('busy by bath: a 00:30 booking of the next date belongs to the work day; empty baths are omitted', () => {
  const baths = workerBusyByBath([
    record(1, '2026-12-15T02:00:00+10:00'),
    record(3, '2026-12-16T00:30:00+10:00'),
    record(2, '2026-12-15T10:00:00+10:00'),
    record(4, '2026-12-15T12:00:00+10:00', { deleted: true, staff_id: big.staffId }),
  ], '2026-12-15');
  assert.equal(baths.length, 1);
  assert.equal(baths[0].bathId, small.id);
  assert.equal(baths[0].bathTitle, small.title);
  assert.deepEqual(baths[0].intervals.map((item) => item.recordId), [2, 3]);
  assert.equal(baths[0].intervals[1].end, Date.parse('2026-12-16T02:30:00+10:00'));
});
