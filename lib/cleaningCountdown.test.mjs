import assert from 'node:assert/strict';
import test from 'node:test';
import { cleaningCountdown, cleaningInterval, cleaningLine, cleaningPhase, isCleaningActive } from './cleaningCountdown.ts';
import { availableLabel, computeCleaningTasks, reconcileCleaning, toCleaningDto, DEFAULT_CLEANING_SETTINGS } from './cleaning.ts';
import { workWindow } from './workerRecords.ts';

const at = (hhmm, date = '2026-12-13') => Date.parse(`${date}T${hhmm}:00+10:00`);
const SMALL = 3872281;
const record = (start, hours, date = '2026-12-13') => ({
  id: 7, staff_id: SMALL, datetime: `${date}T${start}:00+10:00`,
  seance_length: hours * 3600 + 1800, technical_break_duration: 1800, client: { id: 70 },
});

test('countdown: before, at, after the start; in progress and done', () => {
  const start = at('14:00');
  assert.equal(cleaningLine(start, 30, 'waiting', at('13:40')), 'уборка 14:00–14:30, до начала 20 мин');
  assert.equal(cleaningCountdown(start, 'waiting', at('13:40') + 30_000), 'до начала 20 мин');
  assert.equal(cleaningCountdown(start, 'waiting', at('12:30')), 'до начала 1 ч 30 мин');
  assert.equal(cleaningCountdown(start, 'waiting', start), 'пора начинать');
  assert.equal(cleaningCountdown(start, 'problem', at('14:07')), 'начало было 7 мин назад');
  assert.equal(cleaningCountdown(start, 'in_progress', at('14:07')), 'идёт');
  assert.equal(cleaningLine(start, 30, 'done', at('14:40')), 'уборка 14:00–14:30');
});

test('over midnight the dates are shown', () => {
  assert.equal(cleaningInterval(at('23:45'), 30, at('22:00')), '13.12 23:45–14.12 00:15');
  assert.equal(cleaningInterval(at('00:30', '2026-12-14'), 30, at('22:00')), '14.12 00:30–01:00');
});

test('extension or transfer of the record recomputes the stored interval on the next poll', () => {
  const now = at('12:00');
  const window = workWindow(now);
  const settings = DEFAULT_CLEANING_SETTINGS;
  const store = { tasks: {} };
  const line = () => {
    const dto = toCleaningDto('small-7', store.tasks['small-7'], settings, now);
    return cleaningLine(Date.parse(dto.bookingEnd), dto.requiredMinutes, dto.status, now);
  };
  reconcileCleaning(store, computeCleaningTasks([record('12:00', 2)], settings, window), window, now);
  assert.equal(line(), 'уборка 14:00–14:30, до начала 2 ч');
  reconcileCleaning(store, computeCleaningTasks([record('12:00', 3)], settings, window), window, now);
  assert.equal(line(), 'уборка 15:00–15:30, до начала 3 ч');
  reconcileCleaning(store, computeCleaningTasks([record('21:45', 2)], settings, window), window, now);
  assert.equal(line(), 'уборка 13.12 23:45–14.12 00:15, до начала 11 ч 45 мин');
});

test('worker card line drops the date: it is shown at the top of the card instead', () => {
  const start = Date.parse('2026-12-15T00:30:00+10:00');
  assert.equal(cleaningLine(start, 30, 'waiting', Date.parse('2026-12-14T23:50:00+10:00'), false), 'уборка 00:30–01:00, до начала 40 мин');
  assert.equal(cleaningLine(Date.parse('2026-12-14T23:45:00+10:00'), 30, 'done', Date.parse('2026-12-14T23:00:00+10:00'), false), 'уборка 23:45–00:15');
});

test('time for cleaning: free gap to the next booking, or unlimited', () => {
  assert.equal(availableLabel(null), 'Не ограничено');
  assert.equal(availableLabel(150), '2 ч 30 мин');
  assert.equal(availableLabel(45), '45 мин');
  assert.equal(availableLabel(60), '1 ч');
});

test('cleaning phase: upcoming before the booking end, current in the window, past after it', () => {
  const end = at('20:00');
  assert.equal(cleaningPhase(end, 30, at('19:59')), 'upcoming');
  assert.equal(cleaningPhase(end, 30, at('20:00')), 'current');
  assert.equal(cleaningPhase(end, 30, at('20:29')), 'current');
  assert.equal(cleaningPhase(end, 30, at('20:30')), 'past');
  assert.equal(isCleaningActive(end, 30, at('20:29')), true);
  assert.equal(isCleaningActive(end, 30, at('20:30')), false);
});
