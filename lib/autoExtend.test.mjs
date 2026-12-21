import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extensionPrice, journalVersion, timing } from './yclientsJournal.ts';
import { assertStatusChangeAllowed, changeJournal } from './yclientsJournalActions.ts';
import { DEFAULT_BATHS } from './yclientsConfig.ts';
import { saveVisit } from './yclientsStock.ts';
import { invalidateYclientsReads } from './yclientsTransport.ts';

const originalDirectory = process.cwd();
const temporary = await mkdtemp(join(tmpdir(), 'banyamore-extend-'));
process.chdir(temporary);
process.env.YCLIENTS_PARTNER_TOKEN = 'test-partner';
process.env.YCLIENTS_USER_TOKEN = 'test-integration';
const originalFetch = globalThis.fetch;
beforeEach(() => { invalidateYclientsReads(); globalThis.fetch = originalFetch; });
after(async () => { process.chdir(originalDirectory); globalThis.fetch = originalFetch; await rm(temporary, { recursive: true, force: true }); });

const [smallBath, big1] = DEFAULT_BATHS;
const twoHours = (bath) => bath.bookingServices.find((item) => item.durationMinutes === 120).serviceId;
const threeHours = (bath) => bath.bookingServices.find((item) => item.durationMinutes === 180).serviceId;
const catalog = [
  { id: twoHours(smallBath), title: 'Аренда 2 ч', price_min: 6000, price_max: 6000 },
  { id: threeHours(smallBath), title: 'Аренда 3 ч', price_min: 9000, price_max: 9000 },
  { id: twoHours(big1), title: 'Аренда 2 ч', price_min: 7000, price_max: 7000 },
  { id: 20897517, title: 'Продление 30м', price_min: 0, price_max: 0 },
  { id: 20898666, title: 'Продление 1ч', price_min: 0, price_max: 0 },
];

test('extension price is the bath 2-hour tariff divided by two, per hour', () => {
  assert.equal(extensionPrice(3872281, 60, catalog), 3000);
  assert.equal(extensionPrice(3872281, 30, catalog), 1500);
  assert.equal(extensionPrice(big1.staffId, 60, catalog), 3500);
  assert.equal(extensionPrice(big1.staffId, 30, catalog), 1750);
  assert.equal(extensionPrice(3872281, 60, catalog.map((item) => ({ ...item, id: String(item.id) }))), 3000);
  for (const services of [[], [{ id: twoHours(smallBath), price_min: 0 }], [{ id: twoHours(smallBath) }]]) {
    assert.throws(() => extensionPrice(3872281, 60, services),
      (error) => error.message === 'В YCLIENTS не указана цена тарифа бани.' && error.status === 409);
  }
  assert.throws(() => extensionPrice(3922514, 60, catalog), /не указана цена тарифа бани/);
});

test('status «Пришёл» is locked, other statuses can change', () => {
  assert.throws(() => assertStatusChangeAllowed({ attendance: 1 }),
    (error) => error.message === 'Гость пришёл: статус больше не меняется.' && error.status === 409);
  assert.throws(() => assertStatusChangeAllowed({ visit_attendance: 1 }), /статус больше не меняется/);
  assert.doesNotThrow(() => assertStatusChangeAllowed({ attendance: 0 }));
  assert.doesNotThrow(() => assertStatusChangeAllowed({ attendance: 2 }));
  assert.doesNotThrow(() => assertStatusChangeAllowed({ attendance: -1 }));
});

const owner = { role: 'owner', login: 'test' };
const mockYclients = (handler) => {
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    assert.equal(url.hostname, 'api.yclients.com');
    const data = await handler(url.pathname.replace('/api/v1', ''), init?.method ?? 'GET', init?.body ? JSON.parse(init.body) : null);
    return data instanceof Response ? data : Response.json({ success: true, data });
  };
};
const visit = (id, datetime, extra = {}) => ({
  id, staff_id: smallBath.staffId, datetime, attendance: 2, visit_id: 900 + id,
  seance_length: 2 * 3600 + 1800, technical_break_duration: 1800, client: { id: 5, name: 'Гость', phone: '79990000000' },
  services: [{ id: twoHours(smallBath), title: 'Аренда 2 ч', amount: 1, cost_per_unit: 6000, first_cost: 6000, manual_cost: 6000, cost: 6000 }],
  goods_transactions: [], finance_transactions: [{ id: 3, amount: 3000 }], ...extra,
});
const yclients = (state, others = []) => mockYclients((path, method, body) => {
  if (path.startsWith('/record/') && method === 'PUT') {
    state.puts.push(body);
    state.current = { ...state.current, ...body, client: state.current.client,
      services: body.services.map((service) => ({ ...service, cost: service.cost ?? service.manual_cost * service.amount })) };
    return state.current;
  }
  if (method !== 'GET') assert.fail(`запись в YCLIENTS: ${method} ${path}`);
  if (path.startsWith('/record/')) return state.current;
  if (path.startsWith('/records/')) return [state.current, ...others];
  if (path.startsWith('/services/')) return catalog;
  if (/\/(service_categories|goods|storages)\//.test(path)) return [];
  assert.fail(`unexpected ${method} ${path}`);
});
const shown = (state, minutes) => { try { return extensionPrice(Number(state.current.staff_id), minutes, catalog); } catch { return 0; } };
const extend = (state, minutes, expectedPrice = shown(state, minutes)) =>
  changeJournal({ action: 'autoExtend', id: state.current.id, version: journalVersion(state.current), minutes, expectedPrice }, owner);

test('autoExtend +1 час adds «Продление 1ч» at the tariff price and moves the end and cleaning, even after «Пришёл»', async () => {
  const state = { current: visit(51, '2026-12-15T23:00:00+10:00', { attendance: 1 }), puts: [] };
  yclients(state);
  await extend(state, 60);
  assert.equal(state.puts.length, 1);
  const added = state.puts[0].services.find((item) => item.id === 20898666);
  assert.deepEqual([added.amount, added.manual_cost, added.first_cost, added.cost], [1, 3000, 3000, 3000]);
  assert.equal(state.puts[0].seance_length, 3 * 3600 + 1800);
  assert.equal(state.puts[0].technical_break_duration, 1800);
  assert.equal(state.puts[0].attendance, 1);
  const times = timing(state.current);
  assert.equal(new Date(times.end).toISOString(), '2026-12-15T16:00:00.000Z');
  assert.equal(new Date(times.cleanUntil).toISOString(), '2026-12-15T16:30:00.000Z');
  assert.equal(state.current.finance_transactions[0].amount, 3000);
});

test('autoExtend +30 мин in a big bath costs half of the hourly price; a second +30 adds to the same line', async () => {
  const state = { current: visit(52, '2026-12-15T12:00:00+10:00', { staff_id: big1.staffId,
    services: [{ id: twoHours(big1), amount: 1, cost_per_unit: 7000, first_cost: 7000, manual_cost: 7000, cost: 7000 }] }), puts: [] };
  yclients(state);
  await extend(state, 30);
  assert.deepEqual(state.puts[0].services.find((item) => item.id === 20897517).manual_cost, 1750);
  await extend(state, 30);
  const line = state.puts[1].services.filter((item) => item.id === 20897517);
  assert.equal(line.length, 1);
  assert.equal(line[0].amount, 2);
  assert.equal(line[0].cost, 3500);
  assert.equal(state.puts[1].seance_length, 3 * 3600 + 1800);
});

test('autoExtend refuses without time before the next booking and leaves the record unchanged', async () => {
  const state = { current: visit(53, '2026-12-15T12:00:00+10:00'), puts: [] };
  yclients(state, [visit(54, '2026-12-15T15:00:00+10:00')]);
  await assert.rejects(extend(state, 60), (error) => error.status === 409
    && error.message === 'Для продления на 1 час и уборки до следующей брони недостаточно времени.');
  assert.equal(state.puts.length, 0);
  const tight = { current: visit(55, '2026-12-15T12:00:00+10:00'), puts: [] };
  yclients(tight, [visit(56, '2026-12-15T14:30:00+10:00')]);
  await assert.rejects(extend(tight, 30), /Для продления на 30 мин и уборки до следующей брони недостаточно времени\./);
  assert.equal(tight.puts.length, 0);
});

test('autoExtend is refused for «Не пришёл», the cafe, a wrong length and a missing tariff price', async () => {
  const noShow = { current: visit(57, '2026-12-15T12:00:00+10:00', { attendance: -1 }), puts: [] };
  yclients(noShow);
  await assert.rejects(extend(noShow, 30), (error) => error.status === 409);
  const cafe = { current: visit(58, '2026-12-15T12:00:00+10:00', { staff_id: 3922514 }), puts: [] };
  yclients(cafe);
  await assert.rejects(extend(cafe, 30), (error) => error.status === 409);
  const odd = { current: visit(59, '2026-12-15T12:00:00+10:00'), puts: [] };
  yclients(odd);
  await assert.rejects(extend(odd, 45), (error) => error.status === 400);
  assert.equal(noShow.puts.length + cafe.puts.length + odd.puts.length, 0);
  const unpriced = { current: visit(60, '2026-12-15T12:00:00+10:00'), puts: [] };
  mockYclients((path, method) => {
    if (method !== 'GET') assert.fail(`запись в YCLIENTS: ${method} ${path}`);
    if (path.startsWith('/record/')) return unpriced.current;
    if (path.startsWith('/records/')) return [unpriced.current];
    return [];
  });
  await assert.rejects(extend(unpriced, 60), /не указана цена тарифа бани/);
});

test('a stale tab cannot change the status once the fresh record is «Пришёл»', async () => {
  const before = visit(61, '2026-12-15T12:00:00+10:00');
  const arrived = { ...before, attendance: 1 };
  mockYclients((path, method) => {
    if (method !== 'GET') assert.fail(`запись в YCLIENTS: ${method} ${path}`);
    if (path.startsWith('/record/')) return arrived;
    return [];
  });
  for (const status of [0, 2, -1, 1]) {
    await assert.rejects(changeJournal({ action: 'status', id: 61, version: journalVersion(before), status }, owner),
      /Гость пришёл: статус больше не меняется\./, String(status));
  }
  await assert.rejects(changeJournal({ action: 'status', id: 61, version: journalVersion(arrived), status: 2 }, owner), /статус больше не меняется/);
});

test('a 2-hour tariff priced as a range is refused instead of taking the lower price', () => {
  const ranged = catalog.map((item) => item.id === twoHours(smallBath) ? { ...item, price_max: 8000 } : item);
  assert.throws(() => extensionPrice(smallBath.staffId, 60, ranged),
    (error) => error.status === 409 && /диапазоном/.test(error.message));
  assert.equal(extensionPrice(big1.staffId, 60, ranged), 3500);
});

test('autoExtend reports when YCLIENTS drops «Пришёл» while saving the record', async () => {
  const state = { current: visit(62, '2026-12-15T12:00:00+10:00', { attendance: 1 }), puts: [] };
  yclients(state);
  const save = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const response = await save(input, init);
    if (init?.method === 'PUT') state.current = { ...state.current, attendance: 0 };
    return response;
  };
  await assert.rejects(extend(state, 30), (error) => error.status === 409 && /сменился статус/.test(error.message) && /«Пришёл»/.test(error.message));
  assert.equal(state.puts.length, 1);
});

test('extensions can no longer be added with a manual price through addService', async () => {
  const state = { current: visit(63, '2026-12-15T12:00:00+10:00'), puts: [] };
  yclients(state);
  for (const service of [20897517, 20898666]) {
    await assert.rejects(saveVisit({ id: 63, version: journalVersion(state.current), services: [{ service, quantity: 1, price: '100' }] }, owner),
      (error) => error.status === 400 && /«Автопродление»/.test(error.message));
  }
  assert.equal(state.puts.length, 0);
});

test('autoExtend refuses before any write when the shown price differs from the current tariff', async () => {
  const state = { current: visit(64, '2026-12-15T12:00:00+10:00'), puts: [] };
  yclients(state);
  for (const expectedPrice of [2500, null]) {
    await assert.rejects(extend(state, 60, expectedPrice), (error) => error.status === 409
      && error.message === 'Цена продления изменилась: теперь 3000 ₽. Обновите карточку.');
  }
  assert.equal(state.puts.length, 0);
});

test('extension price: price_max null or missing is a fixed price, not a range', () => {
  const id = twoHours(smallBath);
  assert.equal(extensionPrice(smallBath.staffId, 60, [{ id, price_min: 6000, price_max: null }]), 3000);
  assert.equal(extensionPrice(smallBath.staffId, 30, [{ id, price_min: 6000 }]), 1500);
});

test('autoExtend reports when YCLIENTS changed the visit payments while saving', async () => {
  const state = { current: visit(65, '2026-12-15T12:00:00+10:00'), puts: [] };
  yclients(state);
  const save = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const response = await save(input, init);
    if (init?.method === 'PUT') state.current = { ...state.current, finance_transactions: [] };
    return response;
  };
  await assert.rejects(extend(state, 30), (error) => error.status === 409
    && error.message === 'Изменение сохранено, но оплаты визита в YCLIENTS изменились. Откройте визит в YCLIENTS и сверьте оплаты.');
  assert.equal(state.puts.length, 1);
});

test('autoExtend maps a YCLIENTS 409 on save to a readable message', async () => {
  const state = { current: visit(66, '2026-12-15T12:00:00+10:00'), puts: [] };
  yclients(state);
  const read = globalThis.fetch;
  globalThis.fetch = async (input, init) => init?.method === 'PUT'
    ? Response.json({ success: false, meta: { message: 'Время занято' } }, { status: 409 })
    : read(input, init);
  await assert.rejects(extend(state, 30), (error) => error.status === 409
    && error.message === 'Для продления и уборки недостаточно свободного времени.');
});
