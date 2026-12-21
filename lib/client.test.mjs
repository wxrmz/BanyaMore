import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  extractFreeWindows,
  findRecheckedWindow,
  findSuddenWindows,
  isWindowStillFree,
  matchesWindowPrefs,
  occupiedSlotKeys,
  parseWindowParam,
} from './freeWindows.ts';
import {
  canReceive,
  deleteSubscriber,
  getSubscriber,
  isQuietTime,
  listSubscribers,
  matchesAudience,
  pickWindowForSubscriber,
  sanitizeWindowPrefs,
  saveSubscriber,
} from './clientSubscribers.ts';
import { clickSecret, clickToken, deliver, sanitizeRedirectPath, verifiedClickRef } from './clientNotifications.ts';
import { isPostVisible, sanitizeCtaUrl, sanitizePostInput, sortForClient } from './clientContent.ts';
import { detectImageType, isMediaName, mediaPath } from './clientMedia.ts';

const times = Array.from({ length: 48 }, (_, index) => `${String(Math.floor(index / 2)).padStart(2, '0')}:${index % 2 ? '30' : '00'}`);

const day = (date, busy = []) => ({
  date,
  slots: times.map((time) => {
    const isBusy = busy.some(([from, to]) => time >= from && time < to);
    return isBusy ? { time, available: false, status: 'busy' } : { time, available: true, canStartBooking: true, status: 'free' };
  }),
});

const window = (overrides = {}) => ({
  bathId: 'big-1', date: '2026-12-07', start: '19:00', startMin: 19 * 60, endMin: 22 * 60, durationMinutes: 180,
  endKey: 'big-1:2026-12-07T22:00', key: 'big-1:2026-12-07:19:00', ...overrides,
});

const prefs = (overrides = {}) => ({ baths: 'any', days: 'any', minDurationMinutes: 120, mode: 'all', ...overrides });

const subscriber = (overrides = {}) => ({
  idHash: 'x', ref: 'refrefrefrefrefr',
  subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p'.repeat(60), auth: 'a'.repeat(16) } },
  categories: { windows: true, events: false, news: false, offers: false },
  windowPrefs: prefs(),
  consents: { personalData: '2026-12-01T00:00:00Z' },
  createdAt: '', lastSeenAt: '', disabled: false,
  ...overrides,
});

test('free windows: run end keeps 30 min for cleaning, past starts are skipped, short gaps dropped', () => {
  const baths = [{ id: 'big-1', days: [day('2026-12-07', [['00:00', '12:00'], ['15:00', '18:00'], ['22:00', '24:00']]), day('2026-12-08', [['00:00', '24:00']])] }];
  const windows = extractFreeWindows(baths, { now: { date: '2026-12-07', minutes: 13 * 60 + 10 }, onlyDates: ['2026-12-07'] });
  assert.deepEqual(windows.map((item) => [item.start, item.endMin, item.durationMinutes]), [['18:00', 21 * 60 + 30, 210]]);
  assert.equal(windows[0].endKey, 'big-1:2026-12-07T21:30');
});

test('free windows: a window running past midnight belongs to its start date and gets its real end', () => {
  const baths = [{ id: 'small', days: [day('2026-12-07', [['00:00', '21:00']]), day('2026-12-08', [['03:00', '24:00']])] }];
  const [item] = extractFreeWindows(baths, { now: { date: '2026-12-07', minutes: 0 }, onlyDates: ['2026-12-07'] });
  assert.equal(item.start, '21:00');
  assert.equal(item.endMin, 24 * 60 + 150);
  assert.equal(item.endKey, 'small:2026-12-08T02:30');
});

test('free windows: re-check and deep-link parsing', () => {
  const fresh = [window({ start: '18:00', startMin: 18 * 60, durationMinutes: 240 })];
  assert.equal(isWindowStillFree(window(), fresh), true);
  assert.equal(isWindowStillFree(window({ startMin: 20 * 60 + 30 }), fresh), false, 'less than 2 h left');
  assert.equal(isWindowStillFree(window({ bathId: 'small' }), fresh), false);
  assert.deepEqual(parseWindowParam('big-2:2026-12-05:19:00'), { bathId: 'big-2', date: '2026-12-05', start: '19:00', startMin: 1140 });
  assert.equal(parseWindowParam('big-3:2026-12-05:19:00'), null);
  assert.equal(parseWindowParam('big-1:2026-12-05:25:00'), null);
});

test('window prefs: bath, dates, weekday/weekend, time range (incl. over midnight), min duration, mode', () => {
  assert.equal(matchesWindowPrefs(prefs(), window()), true);
  assert.equal(matchesWindowPrefs(prefs({ baths: ['small'] }), window()), false);
  assert.equal(matchesWindowPrefs(prefs({ baths: ['small', 'big-1'] }), window()), true);
  assert.equal(matchesWindowPrefs(prefs({ dateFrom: '2026-12-08' }), window()), false);
  assert.equal(matchesWindowPrefs(prefs({ dateTo: '2026-12-06' }), window()), false);
  assert.equal(matchesWindowPrefs(prefs({ dateFrom: '2026-12-07', dateTo: '2026-12-07' }), window()), true);
  assert.equal(matchesWindowPrefs(prefs({ days: 'weekends' }), window()), false);
  assert.equal(matchesWindowPrefs(prefs({ days: 'weekdays' }), window()), true);
  assert.equal(matchesWindowPrefs(prefs({ days: 'weekends' }), window({ date: '2026-12-12' })), true);
  assert.equal(matchesWindowPrefs(prefs({ timeFrom: '20:00', timeTo: '23:00' }), window()), true, '2 h overlap');
  assert.equal(matchesWindowPrefs(prefs({ timeFrom: '21:00', timeTo: '23:00' }), window()), false, '1 h overlap');
  assert.equal(matchesWindowPrefs(prefs({ timeFrom: '20:00', timeTo: '02:00' }), window({ startMin: 0, endMin: 180 })), true, 'previous evening range reaches 00:00–02:00');
  assert.equal(matchesWindowPrefs(prefs({ minDurationMinutes: 240 }), window()), false);
  assert.equal(matchesWindowPrefs(prefs({ mode: 'sudden' }), window()), false);
  assert.equal(matchesWindowPrefs(prefs({ mode: 'sudden' }), window(), { sudden: true }), true);
});

test('window prefs validation rejects bad input', () => {
  assert.throws(() => sanitizeWindowPrefs({ baths: ['big-3'] }));
  assert.throws(() => sanitizeWindowPrefs({ timeFrom: '19:00' }));
  assert.throws(() => sanitizeWindowPrefs({ timeFrom: '19:15', timeTo: '22:00' }));
  assert.throws(() => sanitizeWindowPrefs({ dateFrom: '2026-12-10', dateTo: '2026-12-01' }));
  assert.throws(() => sanitizeWindowPrefs({ minDurationMinutes: 60 }));
  assert.deepEqual(sanitizeWindowPrefs({ baths: ['big-2', 'small'], mode: 'sudden' }).baths, ['small', 'big-2']);
});

test('sudden: only windows with time that was booked in the previous snapshot', () => {
  const before = [{ id: 'big-1', days: [day('2026-12-07', [['00:00', '12:00'], ['19:00', '22:00']])] }];
  const after = [{ id: 'big-1', days: [day('2026-12-07', [['00:00', '12:00']])] }];
  const now = { date: '2026-12-07', minutes: 0 };
  const previous = occupiedSlotKeys(before);
  const beforeWindows = extractFreeWindows(before, { now });
  const afterWindows = extractFreeWindows(after, { now });
  assert.equal(findSuddenWindows(beforeWindows, previous).size, 0, 'unchanged schedule is not sudden');
  const sudden = findSuddenWindows(afterWindows, previous);
  assert.deepEqual([...sudden], [afterWindows[0].endKey]);
  const nextDay = extractFreeWindows([{ id: 'big-1', days: [day('2026-12-08')] }], { now });
  assert.equal(findSuddenWindows(nextDay, previous).size, 0);
});

test('pick: dedupe per window, daily cap, sudden first, opt-outs', () => {
  const nowMs = Date.parse('2026-12-07T05:00:00Z');
  const a = window();
  const b = window({ endKey: 'big-1:2026-12-08T22:00', key: 'big-1:2026-12-08:19:00', date: '2026-12-08' });
  assert.equal(pickWindowForSubscriber(subscriber(), [a, b], new Set(), { nowMs, dailyCap: 3 }), a);
  assert.equal(pickWindowForSubscriber(subscriber(), [a, b], new Set([b.endKey]), { nowMs, dailyCap: 3 }), b, 'sudden first');
  assert.equal(pickWindowForSubscriber(subscriber({ windowNotified: { [a.endKey]: nowMs } }), [a, b], new Set(), { nowMs, dailyCap: 3 }), b);
  assert.equal(pickWindowForSubscriber(subscriber({ windowNotified: { [a.endKey]: 1, [b.endKey]: 1 } }), [a, b], new Set(), { nowMs, dailyCap: 3 }), null);
  const recent = [nowMs - 1_000, nowMs - 2_000, nowMs - 3_000];
  assert.equal(pickWindowForSubscriber(subscriber({ windowSentAt: recent }), [a], new Set(), { nowMs, dailyCap: 3 }), null, 'cap reached');
  assert.equal(pickWindowForSubscriber(subscriber({ windowSentAt: recent.map((at) => at - 86_400_000) }), [a], new Set(), { nowMs, dailyCap: 3 }), a, 'old sends expire');
  assert.equal(pickWindowForSubscriber(subscriber(), [a], new Set(), { nowMs, dailyCap: 3, onlySudden: true }), null);
  assert.equal(pickWindowForSubscriber(subscriber({ categories: { windows: false, events: true, news: false, offers: false } }), [a], new Set(), { nowMs, dailyCap: 3 }), null);
  assert.equal(pickWindowForSubscriber(subscriber({ disabled: true }), [a], new Set(), { nowMs, dailyCap: 3 }), null);
});

test('quiet hours across midnight', () => {
  assert.equal(isQuietTime(23 * 60, '23:00', '09:00'), true);
  assert.equal(isQuietTime(2 * 60, '23:00', '09:00'), true);
  assert.equal(isQuietTime(9 * 60, '23:00', '09:00'), false);
  assert.equal(isQuietTime(14 * 60, '13:00', '15:00'), true);
  assert.equal(isQuietTime(14 * 60, '10:00', '10:00'), false);
});

test('audience filtering respects category opt-outs and consents', () => {
  const marketingFan = subscriber({ categories: { windows: false, events: true, news: true, offers: false }, consents: { personalData: 'x', marketing: 'x' } });
  const noMarketingConsent = subscriber({ categories: { windows: true, events: true, news: true, offers: true } });
  const smallOnly = subscriber({ windowPrefs: prefs({ baths: ['small'] }) });

  assert.equal(matchesAudience(marketingFan, 'all', 'events'), true);
  assert.equal(matchesAudience(marketingFan, 'all', 'offers'), false, 'opted out of offers');
  assert.equal(matchesAudience(marketingFan, 'news', 'news'), true);
  assert.equal(matchesAudience(noMarketingConsent, 'all', 'events'), false, 'no marketing consent');
  assert.equal(canReceive(noMarketingConsent, 'windows'), true);
  assert.equal(matchesAudience(smallOnly, 'bath:small', 'windows'), true);
  assert.equal(matchesAudience(smallOnly, 'bath:big-1', 'windows'), false);
  assert.equal(matchesAudience(subscriber(), 'bath:big-2', 'windows'), true, 'any bath');
  assert.equal(matchesAudience(subscriber({ subscription: null }), 'all', 'windows'), false);
  assert.equal(matchesAudience(subscriber({ consents: {} }), 'all', 'windows'), false);
});

test('url sanitizing: redirects stay same-origin, CTA links are http(s) or /app', () => {
  assert.equal(sanitizeRedirectPath('/app?window=big-1:2026-12-05:19:00'), '/app?window=big-1:2026-12-05:19:00');
  for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '/app\nx', '', null, `/${'a'.repeat(600)}`]) {
    assert.equal(sanitizeRedirectPath(bad), '/app', String(bad));
  }
  assert.equal(sanitizeCtaUrl('https://n1437834.yclients.com/'), 'https://n1437834.yclients.com/');
  assert.equal(sanitizeCtaUrl('/app#windows'), '/app#windows');
  assert.equal(sanitizeCtaUrl('/admin'), undefined);
  assert.equal(sanitizeCtaUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeCtaUrl('https://user:pass@example.com'), undefined);
  assert.equal(sanitizeCtaUrl('//evil.example'), undefined);
});

test('posts: validation and visibility window', () => {
  assert.throws(() => sanitizePostInput({ type: 'event', status: 'published', title: '', body: 'x' }));
  assert.throws(() => sanitizePostInput({ type: 'event', status: 'published', title: 't', body: 'x'.repeat(5001) }));
  assert.throws(() => sanitizePostInput({ type: 'news', status: 'published', title: 't', body: 'b', image: '/api/media/../../etc/passwd' }));
  assert.throws(() => sanitizePostInput({ type: 'news', status: 'published', title: 't', body: 'b', ctaUrl: 'javascript:alert(1)' }));
  const post = { ...sanitizePostInput({ type: 'event', status: 'published', title: 't', body: 'b', eventStart: '2026-12-10T19:00', eventEnd: '2026-12-10T23:00', publishAt: '2026-12-05T10:00' }), id: 'p', createdAt: '', updatedAt: '' };
  assert.equal(isPostVisible(post, Date.parse('2026-12-05T09:59:00+10:00')), false, 'before publishAt');
  assert.equal(isPostVisible(post, Date.parse('2026-12-06T12:00:00+10:00')), true);
  assert.equal(isPostVisible(post, Date.parse('2026-12-10T23:01:00+10:00')), false, 'event is over');
  assert.equal(isPostVisible({ ...post, status: 'hidden' }, Date.parse('2026-12-06T12:00:00+10:00')), false);
});

test('media: strict file names, path stays in root, type by magic bytes', () => {
  assert.equal(isMediaName(`${'a'.repeat(32)}.jpg`), true);
  for (const bad of ['../x.jpg', `${'a'.repeat(32)}.svg`, `${'A'.repeat(32)}.jpg`, `${'a'.repeat(31)}.png`, `${'a'.repeat(32)}.jpg/..`, '']) {
    assert.equal(isMediaName(bad), false, bad);
    assert.equal(mediaPath(bad), null);
  }
  assert.ok(mediaPath(`${'b'.repeat(32)}.png`).endsWith(path.join('data', 'uploads', `${'b'.repeat(32)}.png`)));
  assert.equal(detectImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(detectImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png');
  assert.equal(detectImageType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), 'webp');
  assert.equal(detectImageType(new TextEncoder().encode('<svg onload=alert(1)>')), null);
});

test('subscribers: consents are required, the secret id is stored hashed, unsubscribe deletes', async () => {
  const originalCwd = process.cwd();
  const dir = mkdtempSync(path.join(tmpdir(), 'banya-client-'));
  process.chdir(dir);
  try {
    const sub = subscriber().subscription;
    await assert.rejects(() => saveSubscriber({ subscription: sub, categories: { windows: true }, consents: {} }), /персональных/);
    await assert.rejects(() => saveSubscriber({ subscription: sub, categories: { events: true }, consents: { personalData: true } }), /рекламных/);
    const { id, view } = await saveSubscriber({ subscription: sub, categories: { windows: true }, consents: { personalData: true } });
    assert.match(id, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(view.consents.personalData, true);
    const stored = await getSubscriber(id);
    assert.notEqual(stored.idHash, id);
    assert.equal(await getSubscriber('x'.repeat(43)), null);
    const updated = await saveSubscriber({ id, categories: { windows: true, news: true }, consents: { personalData: true, marketing: true } });
    assert.equal(updated.id, id);
    assert.equal(updated.view.categories.news, true);
    assert.equal(await deleteSubscriber(id), true);
    assert.equal(await getSubscriber(id), null);
  } finally {
    process.chdir(originalCwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('posts: client order compares publishAt (Vladivostok) and createdAt (UTC) as instants, types never interleave', () => {
  const base = { status: 'published', title: 't', body: 'b', updatedAt: '' };
  const scheduled = { ...base, id: 'a', type: 'news', publishAt: '2026-12-05T10:00', createdAt: '2026-12-01T00:00:00.000Z' };
  const created = { ...base, id: 'b', type: 'news', createdAt: '2026-12-05T05:00:00.000Z' };
  const event = { ...base, id: 'c', type: 'event', eventStart: '2026-12-09T19:00', createdAt: '2026-12-01T00:00:00.000Z' };
  assert.deepEqual([scheduled, event, created].sort(sortForClient).map((post) => post.id), ['c', 'b', 'a']);
});

test('window delivery: dedupe marks and the daily cap are stored before sending (restart-safe)', async () => {
  const originalCwd = process.cwd();
  const dir = mkdtempSync(path.join(tmpdir(), 'banya-deliver-'));
  process.chdir(dir);
  try {
    await saveSubscriber({ subscription: subscriber().subscription, categories: { windows: true }, consents: { personalData: true } });
    const [stored] = await listSubscribers();
    const result = await deliver({
      nid: '00000000-0000-4000-8000-000000000000', title: 't', body: 'b', url: '/app?window=big-1:2026-12-07:19:00',
      category: 'windows', source: 'auto', recipients: [{ ...stored, subscription: null }],
      windowEndKey: 'big-1:2026-12-07T22:00', countsTowardCap: true,
    });
    assert.deepEqual(result, { sent: 0, failed: 1 });
    const [after] = await listSubscribers();
    assert.ok(after.windowNotified['big-1:2026-12-07T22:00']);
    assert.equal(after.windowSentAt.length, 1);
    assert.equal(pickWindowForSubscriber(after, [window()], new Set(), { nowMs: Date.now(), dailyCap: 3 }), null, 'same window is not picked again');
  } finally {
    process.chdir(originalCwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('re-check: same endKey with a later start, a shrunk window inside the original, or gone', () => {
  const original = window();
  const later = window({ start: '20:00', startMin: 20 * 60, durationMinutes: 120, key: 'big-1:2026-12-07:20:00' });
  assert.equal(findRecheckedWindow(original, [later]), later, 'start booked: same endKey');
  const shrunk = window({ endMin: 21 * 60 + 30, durationMinutes: 150, endKey: 'big-1:2026-12-07T21:30' });
  assert.equal(findRecheckedWindow(original, [shrunk]), shrunk, 'end booked: inside the original');
  assert.equal(matchesWindowPrefs(prefs({ minDurationMinutes: 180 }), shrunk), false, 'no longer fits a 3 h preference → skipped');
  assert.equal(findRecheckedWindow(original, [window({ bathId: 'small', endKey: 'small:2026-12-07T22:00' })]), null);
  assert.equal(findRecheckedWindow(original, [window({ endMin: 23 * 60, durationMinutes: 240, endKey: 'big-1:2026-12-07T23:00' })]), null, 'a different, larger window is not this one');
  assert.equal(findRecheckedWindow(original, []), null);
});

test('click links: counted only for a signed ref of an existing recipient', async () => {
  const originalCwd = process.cwd();
  const dir = mkdtempSync(path.join(tmpdir(), 'banya-click-'));
  process.chdir(dir);
  try {
    await saveSubscriber({ subscription: subscriber().subscription, categories: { windows: true }, consents: { personalData: true } });
    const [{ ref }] = await listSubscribers();
    const nid = '00000000-0000-4000-8000-000000000001';
    const secret = await clickSecret();
    assert.equal(await verifiedClickRef(nid, clickToken(secret, nid, ref)), ref);
    assert.equal(await verifiedClickRef('00000000-0000-4000-8000-000000000002', clickToken(secret, nid, ref)), null, 'signed for another notification');
    assert.equal(await verifiedClickRef(nid, ref), null, 'bare ref');
    assert.equal(await verifiedClickRef(nid, clickToken(secret, nid, 'A'.repeat(16))), null, 'not a subscriber');
    assert.equal(await verifiedClickRef(nid, `${ref}.${'x'.repeat(22)}`), null, 'forged signature');
  } finally {
    process.chdir(originalCwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('window end names the day when it runs past midnight', async () => {
  const { formatWindowEnd, formatWindowRange } = await import('./freeWindows.ts');
  const today = '2026-12-06';
  assert.equal(formatWindowEnd({ date: today, endMin: 22 * 60 }, today), '22:00');
  assert.equal(formatWindowEnd({ date: today, endMin: 1440 }, today), '00:00');
  assert.equal(formatWindowEnd({ date: today, endMin: 1440 + 16 * 60 + 30 }, today), 'завтра 16:30');
  assert.equal(formatWindowEnd({ date: '2026-12-07', endMin: 4 * 1440 + 18 * 60 + 30 }, today), 'пт, 11 декабря 18:30');
  assert.equal(formatWindowRange({ date: today, startMin: 19 * 60, endMin: 22 * 60 }, today), 'с 19:00 до 22:00');
});

test('long free windows read in days', async () => {
  const { formatDuration } = await import('./freeWindows.ts');
  assert.equal(formatDuration(150), '2 ч 30 мин');
  assert.equal(formatDuration(98 * 60), '4 дн 2 ч');
  assert.equal(formatDuration(1440), '1 дн');
});
