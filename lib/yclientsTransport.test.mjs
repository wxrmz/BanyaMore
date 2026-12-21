import assert from 'node:assert/strict';
import test from 'node:test';

import { cachedYclientsValue, yclientsRetryDelayMs } from './yclientsTransport.ts';

test('YCLIENTS retry policy never retries a zero-second rate limit immediately', () => {
  assert.equal(yclientsRetryDelayMs({ retryAfter: '0', attempt: 1 }), 1_000);
  assert.equal(yclientsRetryDelayMs({
    retryAfter: null,
    message: 'Превышен лимит запросов, попробуйте повторить запрос через 0 секунд.',
    attempt: 1,
  }), 1_000);
});

test('YCLIENTS retry policy respects provider delays and exponential backoff', () => {
  assert.equal(yclientsRetryDelayMs({ retryAfter: '3', attempt: 1 }), 3_000);
  assert.equal(yclientsRetryDelayMs({ retryAfter: null, attempt: 4 }), 8_000);
  assert.equal(yclientsRetryDelayMs({ retryAfter: '120', attempt: 5 }), 15_000);
});

test('identical concurrent YCLIENTS reads are coalesced into one request', async () => {
  let calls = 0;
  const key = `test:${Date.now()}:${Math.random()}`;
  const load = async () => {
    calls += 1;
    await Promise.resolve();
    return { ok: true };
  };

  const [first, second] = await Promise.all([
    cachedYclientsValue(key, 1_000, load),
    cachedYclientsValue(key, 1_000, load),
  ]);

  assert.deepEqual(first, { ok: true });
  assert.deepEqual(second, { ok: true });
  assert.equal(calls, 1);
});

test('pagination does not silently return a partial report at the page limit', async t => {
  const { fetchPages } = await import('./yclientsApi.ts');
  const previous = {...process.env};
  process.env.YCLIENTS_PARTNER_TOKEN = 'fixture';
  process.env.YCLIENTS_USER_TOKEN = 'fixture';
  t.after(() => {
    for (const key of ['YCLIENTS_PARTNER_TOKEN', 'YCLIENTS_USER_TOKEN']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => Response.json({success:true, data:[++calls]}));
  await assert.rejects(fetchPages(page => '/records/test?page=' + page, 1, {force:true}), /слишком много страниц/);
  assert.equal(calls, 100);
});

test('fresh reads bypass a warm cache and failures are never reused', async () => {
  let calls = 0;
  const load = async () => ++calls;
  assert.equal(await cachedYclientsValue('warm', 60000, load), 1);
  assert.equal(await cachedYclientsValue('warm', 0, load), 2);
  assert.equal(await cachedYclientsValue('warm', 0, load), 3);
  await assert.rejects(cachedYclientsValue('retry', 60000, async () => { throw Error('offline'); }), /offline/);
  assert.equal(await cachedYclientsValue('retry', 60000, load), 4);
});
