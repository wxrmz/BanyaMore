import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { announcePosts, editWatch, runWatches } from './clientAlerts.ts';
import { createPost, updatePost } from './clientContent.ts';
import { getSubscriber, saveSubscriber } from './clientSubscribers.ts';
import { deliver, verifiedClickRef } from './clientNotifications.ts';
import { DEFAULT_BATHS } from './yclientsConfig.ts';

const cwd = process.cwd();
const originalFetch = globalThis.fetch;
const date = '2026-12-14';
const record = (id, time, extra = {}) => ({ id, staff_id: DEFAULT_BATHS[0].staffId, datetime: `${date}T${time}:00+10:00`, seance_length: 7200, technical_break_duration: 1800, ...extra });
const request = { bath: 'small', date, from: '12:00', to: '14:00' };

async function setup(t, { failPush = false } = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'bm-inbox-'));
  process.chdir(temp);
  t.after(async () => { process.chdir(cwd); globalThis.fetch = originalFetch; await rm(temp, { recursive: true, force: true }); });
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-13T01:00:00+10:00') });
  const device = (n) => saveSubscriber({
    subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/inbox' + n, keys: { p256dh: 'p'.repeat(60), auth: 'a'.repeat(16) } },
    categories: { windows: true, news: true }, consents: { personalData: true, marketing: true },
  });
  const a = await device(1);
  const b = await device(2);
  const sent = [];
  const send = (input) => deliver(input, async ([sub], payload) => {
    sent.push({ endpoint: sub.endpoint, ...payload });
    return [{ ok: !failPush, gone: false, endpoint: sub.endpoint }];
  });
  const yc = { rows: [record(1, '12:00')], starts: [] };
  globalThis.fetch = async (input) => Response.json({ success: true, data: String(input).includes('/records/') ? yc.rows : yc.starts });
  return { ids: { a: a.id, b: b.id }, read: (id) => getSubscriber(id), send, sent, yc };
}

for (const [name, change] of [['deleted', { deleted: true }], ['no-show', { attendance: -1 }]]) {
  test(`watch fires once when the whole interval frees up: ${name}`, async (t) => {
    const { ids, read, send, sent, yc } = await setup(t);
    await editWatch(await read(ids.a), request);
    await runWatches(send);
    assert.equal(sent.length, 0, 'busy interval stays quiet');

    yc.rows = [record(1, '12:00', change)];
    yc.starts = ['12:00'];
    await Promise.all([runWatches(send), runWatches(send)]);
    await runWatches(send);
    assert.equal(sent.length, 1, 'the same event processed again creates no duplicate');
    assert.equal(sent[0].title, 'Освободилось выбранное время');
    assert.equal(sent[0].body, 'Малая баня · 14.12.2026 · 12:00–14:00');
    const a = await read(ids.a);
    assert.deepEqual(a.watches, []);
    assert.equal(a.inbox.length, 1);
    assert.equal(a.inbox[0].body, sent[0].body);
  });
}

test('partly occupied interval does not notify (booking or its cleaning overlaps)', async (t) => {
  const { ids, read, send, sent, yc } = await setup(t);
  await editWatch(await read(ids.a), request);
  yc.starts = ['12:00'];
  for (const rows of [
    [record(1, '12:00', { deleted: true }), record(2, '13:00')],
    [record(1, '12:00', { attendance: -1 }), record(2, '10:30')],
    [record(1, '12:00', { deleted: true }), record(2, '14:00')],
  ]) {
    yc.rows = rows;
    await runWatches(send);
  }
  assert.equal(sent.length, 0);
  assert.equal((await read(ids.a)).watches.length, 1, 'request is still remembered');
});

test('history is per device: only the device secret reads it, links verify only for their recipient', async (t) => {
  const { ids, read, send, sent, yc } = await setup(t);
  await editWatch(await read(ids.a), request);
  yc.rows = [record(1, '12:00', { deleted: true })];
  yc.starts = ['12:00'];
  await runWatches(send);

  const post = await createPost({ title: 'Новость', body: 'Полный текст публикации', type: 'news', status: 'published' });
  await announcePosts(send);
  await updatePost(post.id, { title: 'Новость (правка)', body: 'Полный текст публикации', type: 'news', status: 'published' });
  await announcePosts(send);
  assert.equal(sent.length, 3, 'one window push to A, one post push to each device, none on edit');

  const a = await read(ids.a);
  const b = await read(ids.b);
  assert.deepEqual(a.inbox.map((m) => m.title), ['Новость', 'Освободилось выбранное время']);
  assert.deepEqual(b.inbox.map((m) => m.title), ['Новость']);
  assert.equal(b.inbox[0].url, '/app#post-' + post.id);
  assert.ok(!b.inbox.some((m) => m.url.startsWith('/app?window=')), 'A\'s window alert never reaches B');

  for (const guess of ['', a.ref, a.idHash, ids.a.slice(0, 42), ids.a + 'x', '../' + ids.a]) assert.equal(await read(guess), null);

  const windowMsg = a.inbox[1];
  const tokenFor = (endpoint) => new URL(sent.find((s) => s.endpoint === endpoint).url, 'https://x.test').searchParams.get('s');
  const aToken = new URL(sent[0].url, 'https://x.test').searchParams.get('s');
  assert.equal(await verifiedClickRef(windowMsg.id, aToken), a.ref);
  assert.equal(await verifiedClickRef(windowMsg.id, aToken.replace(/^[^.]+/, b.ref)), null, 'cannot swap in another ref');
  assert.equal(await verifiedClickRef(a.inbox[0].id, tokenFor('https://fcm.googleapis.com/fcm/send/inbox2')), b.ref);
});

test('a failed push is still kept in the device history', async (t) => {
  const { ids, read, send } = await setup(t, { failPush: true });
  const post = await createPost({ title: 'Акция', body: 'Текст', type: 'news', status: 'published' });
  await announcePosts(send);
  assert.equal((await read(ids.a)).inbox[0].url, '/app#post-' + post.id);
});
