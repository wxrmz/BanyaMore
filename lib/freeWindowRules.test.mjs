import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freeWindowsCopyText } from './availabilityCopyText.ts';
import { scheduleText, workerBusyByBath } from './yclientsJournal.ts';
import { bathDefinitions } from './yclientsConfig.ts';
import { clock } from './workerRecords.ts';

const times = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const day = (date, freeFrom, freeTo = '24:00') => ({
  date,
  slots: times.map((time) => ({ time, status: time >= freeFrom && time < freeTo ? 'free' : 'busy' })),
});
const copy = (today, tomorrow) => freeWindowsCopyText([{ title: 'Малая баня', days: tomorrow ? [today, tomorrow] : [today] }], '2026-12-15');

test('copy: free window running past midnight shows only its start', () => {
  assert.match(copy(day('2026-12-15', '23:00'), day('2026-12-16', '00:00', '05:00')), /^Малая баня\nс 23:00$/m);
});

test('copy: free window ending exactly at midnight shows «до 24:00»', () => {
  assert.match(copy(day('2026-12-15', '23:00'), day('2026-12-16', '00:00', '00:30')), /^с 23:00 до 24:00$/m);
});

test('copy: fully free day is «полностью свободна»', () => {
  assert.match(copy(day('2026-12-15', '00:00'), day('2026-12-16', '00:00', '03:00')), /^Малая баня\nполностью свободна$/m);
});

test('copy: first line is the date', () => {
  assert.equal(copy(day('2026-12-15', '23:00'), day('2026-12-16', '00:00')).split('\n')[0], 'Свободные окна на 15.12.2026');
});

const staff = bathDefinitions[0].staffId;
const record = (id, datetime, hours = 2) => ({
  id, staff_id: staff, datetime, attendance: 0, seance_length: hours * 3600 + 1800, technical_break_duration: 1800,
  services: [], goods_transactions: [], finance_transactions: [],
});
const past = Date.parse('2026-12-01T00:00:00+10:00');
const smallBath = (text) => text.split('\n\n').find((block) => block.startsWith(bathDefinitions[0].title));

test('schedule: free window running past midnight shows only its start', () => {
  const text = scheduleText([record(1, '2026-12-15T17:00:00+10:00', 4), record(2, '2026-12-16T05:00:00+10:00')], '2026-12-15', 'free', past);
  assert.match(smallBath(text), /\nс 21:30$/);
});

test('schedule: free window ending exactly at midnight shows «до 24:00»', () => {
  const text = scheduleText([record(1, '2026-12-15T17:00:00+10:00', 4), record(2, '2026-12-16T00:30:00+10:00')], '2026-12-15', 'free', past);
  assert.match(smallBath(text), /\nс 21:30 до 24:00$/);
});

test('schedule: fully free day is «полностью свободна»', () => {
  assert.match(smallBath(scheduleText([], '2026-12-15', 'free', past)), /\nполностью свободна$/);
});

test('schedule: free text starts with the date', () => {
  assert.equal(scheduleText([], '2026-12-15', 'free', past).split('\n')[0], 'Свободные окна на 15.12.2026');
});

test('busy for a day lists only bookings that start on that day', () => {
  const night = record(1, '2026-12-14T23:00:00+10:00');
  const morning = record(2, '2026-12-15T10:00:00+10:00');
  const today = scheduleText([night, morning], '2026-12-15', 'busy');
  assert.doesNotMatch(today, /00:00/);
  assert.match(today, /^10:00 - 12:00$/m);
  assert.match(scheduleText([night, morning], '2026-12-14', 'busy'), /^23:00 - /m);
  assert.doesNotMatch(smallBath(scheduleText([night], '2026-12-15', 'free', past)), /полностью свободна/);
});

test('worker busy view: a day runs 06:00→06:00, night bookings belong to the previous day', () => {
  const early = record(1, '2026-12-15T02:00:00+10:00');
  const morning = record(2, '2026-12-15T10:00:00+10:00');
  const night = record(3, '2026-12-16T01:00:00+10:00');
  const labels = (date) => workerBusyByBath([early, morning, night], date)[0].intervals.map((item) => `${clock(item.start)}-${clock(item.end)}`);
  assert.deepEqual(labels('2026-12-15'), ['10:00-12:00', '01:00-03:00']);
  assert.deepEqual(labels('2026-12-14'), ['02:00-04:00']);
});
