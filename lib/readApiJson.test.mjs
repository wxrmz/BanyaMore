import test from 'node:test';
import assert from 'node:assert/strict';
import { readApiJson } from './readApiJson.ts';

test('readApiJson parses JSON and explains nginx HTML errors', async () => {
  assert.deepEqual(await readApiJson(Response.json({ ok: true })), { ok: true });
  const html = (status) => new Response('<html><head><title>504</title></head></html>', { status, headers: { 'content-type': 'text/html' } });
  await assert.rejects(readApiJson(html(504)), /отчёт ещё собирается/);
  await assert.rejects(readApiJson(html(502)), /код 502/);
});
