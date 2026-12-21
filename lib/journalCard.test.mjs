import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { equivalentRental, extensionLimit, journalVersion, timing, visibleJournalCards } from './yclientsJournal.ts';
import { changeJournal } from './yclientsJournalActions.ts';
import { bathDefinitions } from './yclientsConfig.ts';
import { localDate } from './workerRecords.ts';
import { invalidateYclientsReads } from './yclientsTransport.ts';
import { catalogMatches } from '../components/admin/yclients/shared.ts';
import { changeVisitGoods, saveVisit } from './yclientsStock.ts';
import { changeVisitPayment } from './yclientsPayments.ts';

const originalDirectory = process.cwd();
const temporary = await mkdtemp(join(tmpdir(), 'banyamore-card-'));
process.chdir(temporary);
process.env.YCLIENTS_PARTNER_TOKEN = 'test-partner';
process.env.YCLIENTS_USER_TOKEN = 'test-integration';
const originalFetch = globalThis.fetch;
beforeEach(() => { invalidateYclientsReads(); globalThis.fetch = originalFetch; });
after(async () => { process.chdir(originalDirectory); globalThis.fetch = originalFetch; await rm(temporary, { recursive: true, force: true }); });

const small = bathDefinitions[0].staffId;
const big = bathDefinitions[1];
const record = (id, datetime, hours = 2, staff_id = small) => ({
  id, staff_id, datetime, attendance: 2, seance_length: hours * 3600 + 1800, technical_break_duration: 1800,
  services: [], goods_transactions: [], finance_transactions: [],
});
const at = (text) => Date.parse(text);
const mockYclients = (handler) => {
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    assert.equal(url.hostname, 'api.yclients.com');
    const data = await handler(url.pathname.replace('/api/v1', ''), init?.method ?? 'GET', init?.body ? JSON.parse(init.body) : null);
    return data instanceof Response ? data : Response.json({ success: true, data });
  };
};
const owner = { role: 'owner', login: 'test' };

test('maximum extension counts the next booking of the same bath and 30 minutes of cleaning', () => {
  const night = record(1, '2026-12-12T23:00:00+10:00');
  const next = record(2, '2026-12-13T17:00:00+10:00');
  const otherBath = record(3, '2026-12-13T02:00:00+10:00', 2, big.staffId);
  const noShow = { ...record(4, '2026-12-13T03:00:00+10:00'), attendance: -1 };
  const card = visibleJournalCards([night, next, otherBath, noShow], '2026-12-12').find((item) => item.id === 1);
  assert.equal(card.maxExtension, 930);
  assert.equal(new Date(card.end + card.maxExtension * 60_000).toISOString(), '2026-12-13T06:30:00.000Z');
  assert.equal(extensionLimit(night, [night, record(5, '2026-12-13T01:20:00+10:00')], '2026-12-12'), 0);
  assert.equal(extensionLimit(night, [night], '2026-12-12'), (at('2026-12-14T00:00:00+10:00') - at('2026-12-13T01:30:00+10:00')) / 60_000);
});

test('a night booking shows both rental dates and appears on the next day too', () => {
  const night = record(1, '2026-12-12T23:00:00+10:00');
  for (const day of ['2026-12-12', '2026-12-13']) {
    const [card] = visibleJournalCards([night], day);
    assert.equal(localDate(card.start), '2026-12-12');
    assert.equal(localDate(card.end), '2026-12-13');
    assert.equal(card.cleanUntil - card.end, 1_800_000);
  }
});

test('move to another bath keeps client, visit and payments and sends the required fields without a rights pre-check', async () => {
  let current = { ...record(20, '2026-12-12T23:00:00+10:00'), client: { id: 5, name: 'Никита', phone: '79990000000' },
    services: [{ id: 20671398, title: 'Аренда 2 ч', amount: 1, cost_per_unit: 4000, first_cost: 4000, manual_cost: 4000, cost: 4000 }],
    goods_transactions: [{ id: 7, amount: -4 }], finance_transactions: [{ id: 3, amount: 700 }] };
  const busy = record(30, '2026-12-13T17:00:00+10:00', 2, big.staffId);
  const sent = [];
  mockYclients((path, method, body) => {
    if (path.startsWith('/records/')) return [current, busy];
    if (path.startsWith('/record/')) {
      if (method === 'PUT') { sent.push(body); current = { ...current, ...body, client: current.client }; }
      return current;
    }
    if (path.startsWith('/services/')) return [{ id: 20671209, title: 'Аренда 2 ч', price_min: 7000, price_max: 7000 }];
    if (/\/(service_categories|goods|storages)\//.test(path)) return [];
    assert.fail(`unexpected ${method} ${path}`);
  });
  const move = (input) => changeJournal({ id: 20, version: journalVersion(current), action: 'move', date: '2026-12-13', ...input }, owner);
  await assert.rejects(move({ bath: big.id, time: '15:00' }), /уборкой/);
  await assert.rejects(move({ bath: big.id, time: '16:45' }), /уборкой/);
  assert.equal(sent.length, 0);
  await move({ bath: big.id, time: '14:30' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].staff_id, big.staffId);
  assert.equal(sent[0].datetime, '2026-12-13 14:30:00');
  assert.equal(sent[0].seance_length, 9000);
  assert.deepEqual(sent[0].services.map((item) => [item.id, item.amount, item.cost]), [[20671209, 1, 7000]]);
  assert.equal(sent[0].client.phone, '79990000000');
  assert.equal(sent[0].attendance, current.attendance);
  assert.equal(current.finance_transactions[0].amount, 700);
  assert.equal(current.goods_transactions[0].amount, -4);
  await move({ time: '20:00' });
  assert.equal(current.datetime, '2026-12-13 20:00:00');
  assert.deepEqual(sent[1].services.map((item) => [item.id, item.amount, item.cost]), [[20671209, 1, 7000]]);
});

test('a move refused by YCLIENTS permissions returns a clear message', async () => {
  const current = record(21, '2026-12-12T12:00:00+10:00');
  mockYclients((path, method) => {
    if (path.startsWith('/records/')) return [current];
    if (path.startsWith('/record/') && method === 'PUT') {
      return Response.json({ success: false, meta: { message: 'Нет доступа' } }, { status: 403 });
    }
    if (path.startsWith('/record/')) return current;
    assert.fail(path);
  });
  await assert.rejects(changeJournal({ id: 21, version: journalVersion(current), action: 'move', date: '2026-12-13', time: '12:00' }, owner),
    (error) => /Нет доступа/.test(error.message) && /Изменять сотрудника и время записи/.test(error.message) && error.status === 403);
});

test('status goes through «Изменить визит» with the visit unchanged and is read back into the journal', async () => {
  let current = { ...record(22, '2026-12-12T23:00:00+10:00'), visit_id: 900, client: { id: 6, name: 'Тест', phone: '79990000001' },
    services: [{ id: 1, amount: 1, cost: 3000 }], goods_transactions: [{ id: 7, amount: -1, good_id: 5 }],
    finance_transactions: [{ id: 3, amount: 700 }], comment: 'веники' };
  let body;
  mockYclients((path, method, payload) => {
    if (path === '/visits/900/22' && method === 'PUT') { body = payload; current = { ...current, attendance: payload.attendance }; return {}; }
    if (path.startsWith('/record/') && method === 'GET') return current;
    assert.fail(`${method} ${path}`);
  });
  await changeJournal({ id: 22, version: journalVersion(current), action: 'status', status: 1 }, owner);
  assert.equal(body.attendance, 1);
  assert.equal(body.comment, 'веники');
  assert.deepEqual(body.services, [{ id: 1, amount: 1, cost: 3000, record_id: 22 }]);
  assert.deepEqual(body.goods_transactions, [{ id: 7, amount: -1, good_id: 5 }]);
  assert.deepEqual([body.new_transactions, body.deleted_transaction_ids], [[], []]);
  assert.equal(visibleJournalCards([current], '2026-12-13')[0].status, 1);
});

test('an extension across midnight moves the rental end and the cleaning', async () => {
  let current = record(23, '2026-12-12T23:00:00+10:00');
  mockYclients((path, method, body) => {
    if (path.startsWith('/record/') && method === 'PUT') {
      current = { ...current, ...body, services: body.services.map((service) => ({ ...service, title: 'Продление 1 ч' })) };
      return current;
    }
    if (path.startsWith('/record/')) return current;
    if (path.startsWith('/records/')) return [current];
    if (path.startsWith('/services/')) return [{ id: 20898666, title: 'Продление 1 ч', price_min: 0, price_max: 0 }, { id: 20671398, price_min: 6000, price_max: 6000 }];
    if (/\/(service_categories|goods|storages)\//.test(path)) return [];
    assert.fail(path);
  });
  await changeJournal({ action: 'autoExtend', id: 23, version: journalVersion(current), minutes: 60, expectedPrice: 3000 }, owner);
  assert.equal(current.services.find((service) => service.id === 20898666).manual_cost, 3000);
  const times = timing(current);
  assert.equal(new Date(times.end).toISOString(), '2026-12-12T16:00:00.000Z');
  assert.equal(new Date(times.cleanUntil).toISOString(), '2026-12-12T16:30:00.000Z');
});

test('catalog search matches any part of the title regardless of case', () => {
  const items = [{ id: 1, title: 'Харбин' }, { id: 2, title: 'Веник дубовый' }, { id: 3, title: 'Чай' }];
  assert.deepEqual(catalogMatches(items, 'хар').map((item) => item.id), [1]);
  assert.deepEqual(catalogMatches(items, 'вен').map((item) => item.id), [2]);
  assert.deepEqual(catalogMatches(items, 'ВЕНИК ДУБОВЫЙ').map((item) => item.id), [2]);
  assert.deepEqual(catalogMatches(items, 'бин').map((item) => item.id), [1]);
  assert.equal(catalogMatches(items, '').length, 3);
});

const TWO_HOURS = 20671398;
const FIVE_HOURS = 20671416;
const rentalRecord = (id) => ({ ...record(id, '2026-12-15T03:00:00+10:00'),
  services: [{ id: TWO_HOURS, title: 'Аренда 2 ч', amount: 1, cost_per_unit: 6000, first_cost: 6000, manual_cost: 6000, cost: 6000 }] });
const rentalYclients = (state, others = []) => mockYclients((path, method, body) => {
  if (path.startsWith('/record/') && method === 'PUT') {
    state.put = body;
    state.current = { ...state.current, ...body, services: body.services.map((service) => ({ ...service, cost: service.cost ?? service.manual_cost })) };
    return state.current;
  }
  if (path.startsWith('/record/')) return state.current;
  if (path.startsWith('/records/')) return [state.current, ...others];
  if (path.startsWith('/services/')) return [{ id: FIVE_HOURS, title: 'Аренда 5 ч', price_min: 12000, price_max: 12000 }, { id: TWO_HOURS, title: 'Аренда 2 ч', price_min: 6000, price_max: 6000 }];
  if (/\/(service_categories|goods|storages)\//.test(path)) return [];
  assert.fail(path);
});

test('replaceRental 2 ч → 5 ч сдвигает конец аренды и уборку', async () => {
  const state = { current: rentalRecord(31) };
  rentalYclients(state);
  await changeJournal({ action: 'replaceRental', id: 31, version: journalVersion(state.current), service: FIVE_HOURS }, owner);
  assert.equal(state.put.seance_length, 5 * 3600 + 1800);
  assert.equal(state.put.technical_break_duration, 1800);
  assert.deepEqual(state.put.services.map((service) => service.id), [FIVE_HOURS]);
  assert.equal(state.put.services[0].manual_cost, 12000);
  const times = timing(state.current);
  assert.equal(new Date(times.end).toISOString(), '2026-12-14T22:00:00.000Z');
});

test('replaceRental отказывает, если не хватает времени с учётом уборки', async () => {
  const state = { current: rentalRecord(32) };
  rentalYclients(state, [record(33, '2026-12-15T08:15:00+10:00')]);
  await assert.rejects(changeJournal({ action: 'replaceRental', id: 32, version: journalVersion(state.current), service: FIVE_HOURS }, owner),
    /с учётом уборки/);
  assert.equal(state.put, undefined);
});

test('после «Пришёл» вкладка, открытая раньше, не может сохранить изменения визита', async () => {
  const before = { ...rentalRecord(41), visit_id: 900, documents: [{ id: 81, type_id: 7 }] };
  const arrived = { ...before, attendance: 1 };
  const version = journalVersion(before);
  mockYclients((path, method) => {
    if (method !== 'GET') assert.fail(`запись в YCLIENTS: ${method} ${path}`);
    if (path.startsWith('/record/')) return arrived;
    if (path.startsWith('/records/')) return [arrived];
    if (path.endsWith('/sale/81')) return { state: { items: [{ cost_to_pay_total: 6000 }], payment_transactions: [], loyalty_transactions: [] }, payment_methods: [] };
    return [];
  });
  const locked = /только для просмотра/;
  for (const body of [
    { action: 'deleteService', service: TWO_HOURS },
    { action: 'kitchenComment', kitchenComment: 'без лука' }, { action: 'replaceRental', service: FIVE_HOURS },
    { action: 'move', bathId: 'big-1', date: '2026-12-15', time: '10:00' },
  ]) await assert.rejects(changeJournal({ ...body, id: 41, version }, owner), locked, body.action);
  await assert.rejects(changeVisitGoods({ action: 'addGood', id: 41, version, goodId: 1, storage: 1, quantity: 1 }, owner), locked);
  await assert.rejects(saveVisit({ id: 41, version, services: [{ service: 10001, quantity: 1 }] }, owner), locked);
  await assert.rejects(changeVisitGoods({ action: 'deleteGood', id: 41, version, transaction: 5 }, owner), locked);
  await assert.rejects(changeVisitPayment({ action: 'grantPromo', id: 41, version: 'old', typeId: 1 }, 'owner'), /Счёт изменился/);
});

test('equivalentRental finds the target bath tariff of the same length', () => {
  const big1 = bathDefinitions[1].staffId;
  const threeHoursBig1 = equivalentRental(20671404, big1);
  assert.deepEqual([threeHoursBig1?.serviceId, threeHoursBig1?.durationMinutes], [20671215, 180]);
  assert.equal(equivalentRental(999, big1), null);
  assert.equal(equivalentRental(20671404, 3922514), null);
  const same = equivalentRental(20671404, small);
  assert.deepEqual([same?.serviceId, same?.durationMinutes], [20671404, 180]);
  const big2 = equivalentRental(20671215, bathDefinitions[2].staffId);
  assert.deepEqual([big2?.serviceId, big2?.durationMinutes], [20671314, 180]);
});

const SMALL_3H = 20671404;
const BIG1_3H = 20671215;
const KITCHEN_TEA = { id: 777, title: 'Чай', amount: 2, cost_per_unit: 300, first_cost: 300, manual_cost: 300, cost: 600 };
const smallVisit = (id, extra = {}) => ({ ...record(id, '2026-12-16T12:00:00+10:00', 3), visit_id: 900 + id,
  client: { id: 5, name: 'Гость', phone: '79990000000' },
  services: [{ id: SMALL_3H, title: 'Аренда 3 ч', amount: 1, cost_per_unit: 9000, first_cost: 9000, manual_cost: 9000, cost: 9000 }, KITCHEN_TEA],
  goods_transactions: [{ id: 7, amount: -1 }], finance_transactions: [{ id: 3, amount: 3000 }], ...extra });
const moveCatalog = [
  { id: SMALL_3H, title: 'Аренда 3 ч', price_min: 9000, price_max: 9000 },
  { id: BIG1_3H, title: 'Аренда 3 ч', price_min: 10500, price_max: 10500 },
];
const moveYclients = (state, { catalog = moveCatalog, others = [], afterPut, loyalty = [] } = {}) => (invalidateYclientsReads(), mockYclients((path, method, body) => {
  if (path.startsWith('/record/') && method === 'PUT') {
    state.puts.push(body);
    state.current = { ...state.current, ...body, client: state.current.client,
      services: body.services.map((service) => ({ ...service, cost: service.cost ?? service.manual_cost * service.amount })) };
    if (afterPut) state.current = afterPut(state.current);
    return state.current;
  }
  if (method !== 'GET') assert.fail(`запись в YCLIENTS: ${method} ${path}`);
  if (path.startsWith('/record/')) return state.current;
  if (path.startsWith('/records/')) return [state.current, ...others];
  if (path.startsWith('/services/')) return catalog;
  if (path === `/visit/loyalty/transactions/${state.current.visit_id}`) return loyalty;
  if (/\/(service_categories|goods|storages)\//.test(path)) return [];
  assert.fail(`unexpected ${method} ${path}`);
}));
const moveTo = (state, bath, time = '15:00', date = '2026-12-16') =>
  changeJournal({ action: 'move', id: state.current.id, version: journalVersion(state.current), bath, date, time }, owner);

test('move МБ → ББ1 swaps the rental for the 3-hour ББ1 tariff at the catalog price in one PUT', async () => {
  const state = { current: smallVisit(70), puts: [] };
  moveYclients(state);
  await moveTo(state, 'big-1');
  assert.equal(state.puts.length, 1);
  const put = state.puts[0];
  assert.equal(put.staff_id, big.staffId);
  assert.equal(put.datetime, '2026-12-16 15:00:00');
  assert.equal(put.seance_length, 3 * 3600 + 1800);
  assert.equal(put.technical_break_duration, 1800);
  assert.equal(put.attendance, 2);
  const rental = put.services.find((item) => item.id === BIG1_3H);
  assert.deepEqual([rental.amount, rental.manual_cost, rental.first_cost, rental.cost, rental.discount], [1, 10500, 10500, 10500, 0]);
  assert.equal(put.services.some((item) => item.id === SMALL_3H), false);
  assert.deepEqual(put.services.map((item) => item.id), [BIG1_3H, 777]);
  assert.deepEqual([put.services[1].amount, put.services[1].manual_cost, put.services[1].cost], [2, 300, 600]);
  const card = visibleJournalCards([state.current], '2026-12-16')[0];
  assert.deepEqual([card.bathId, card.total, card.paid, card.balance], ['big-1', 11100, 3000, 8100]);
  assert.equal(state.current.goods_transactions[0].amount, -1);
});

test('move to another bath is refused before any write when the tariff has no analogue or no price', async () => {
  const reason = 'В бане «Большая баня 1» нет аналогичной услуги «Аренда 3 ч». Запись не изменена.';
  for (const catalog of [moveCatalog.filter((item) => item.id !== BIG1_3H), [{ id: BIG1_3H, price_min: 0, price_max: 0 }],
    [{ id: BIG1_3H, price_min: 10000, price_max: 12000 }]]) {
    const state = { current: smallVisit(71), puts: [] };
    moveYclients(state, { catalog });
    await assert.rejects(moveTo(state, 'big-1'), (error) => error.status === 409 && error.message === reason);
    assert.equal(state.puts.length, 0);
  }
  const bare = { current: smallVisit(72, { services: [KITCHEN_TEA] }), puts: [] };
  moveYclients(bare);
  await assert.rejects(moveTo(bare, 'big-1'), (error) => error.status === 409 && /нет аналогичной услуги/.test(error.message)
    && /Запись не изменена\./.test(error.message));
  assert.equal(bare.puts.length, 0);
  const odd = { current: smallVisit(73, { services: [{ id: 20671398, title: 'Аренда 2 ч', amount: 1, cost: 6000 }] }), puts: [] };
  moveYclients(odd, { catalog: [{ id: 20671209, price_min: 7000, price_max: 7000 }] });
  await moveTo(odd, 'big-1');
  assert.equal(odd.puts.length, 1);
});

test('move to another bath takes a target tariff with price_max null or missing as a fixed price', async () => {
  for (const [id, extra] of [[84, { price_max: null }], [85, {}]]) {
    const state = { current: smallVisit(id), puts: [] };
    moveYclients(state, { catalog: [{ id: BIG1_3H, title: 'Аренда 3 ч', price_min: 10500, ...extra }] });
    await moveTo(state, 'big-1');
    assert.equal(state.puts[0].services.find((item) => item.id === BIG1_3H).manual_cost, 10500);
  }
});

test('move to a cheaper bath is refused when the new total is below what was already paid', async () => {
  const state = { current: { ...smallVisit(74), staff_id: big.staffId,
    services: [{ id: BIG1_3H, title: 'Аренда 3 ч', amount: 1, cost_per_unit: 10500, first_cost: 10500, manual_cost: 10500, cost: 10500 }],
    finance_transactions: [{ id: 3, amount: 10500 }] }, puts: [] };
  moveYclients(state);
  await assert.rejects(moveTo(state, 'small'), (error) => error.status === 409
    && error.message === 'С новым тарифом сумма станет меньше уже оплаченной. Сначала оформите возврат.');
  assert.equal(state.puts.length, 0);
});

test('move to another bath reports when YCLIENTS did not take the new rental or changed the payments', async () => {
  const kept = { current: smallVisit(75), puts: [] };
  moveYclients(kept, { afterPut: (saved) => ({ ...saved, services: [{ id: SMALL_3H, amount: 1, cost: 9000 }, KITCHEN_TEA] }) });
  await assert.rejects(moveTo(kept, 'big-1'), (error) => error.status === 409 && /не подтвердил итог операции/.test(error.message));
  const dropped = { current: smallVisit(76), puts: [] };
  moveYclients(dropped, { afterPut: (saved) => ({ ...saved, finance_transactions: [] }) });
  await assert.rejects(moveTo(dropped, 'big-1'), (error) => error.status === 409 && /оплаты визита в YCLIENTS изменились/.test(error.message));
  const reset = { current: smallVisit(77), puts: [] };
  moveYclients(reset, { afterPut: (saved) => ({ ...saved, attendance: 0 }) });
  await assert.rejects(moveTo(reset, 'big-1'), (error) => error.status === 409 && /сменился статус/.test(error.message) && /«Подтвердил»/.test(error.message));
  const lost = { current: smallVisit(79), puts: [] };
  moveYclients(lost, { afterPut: (saved) => ({ ...saved, services: saved.services.filter((item) => item.id !== KITCHEN_TEA.id) }) });
  await assert.rejects(moveTo(lost, 'big-1'), (error) => error.status === 409 && /не подтвердил итог операции/.test(error.message));
  const goods = { current: smallVisit(80), puts: [] };
  moveYclients(goods, { afterPut: (saved) => ({ ...saved, goods_transactions: [] }) });
  await assert.rejects(moveTo(goods, 'big-1'), (error) => error.status === 409 && /не подтвердил итог операции/.test(error.message));
});

test('move to another bath: a recalculated cost of another line is fine, a dropped line is not', async () => {
  const recalculated = { current: smallVisit(81), puts: [] };
  moveYclients(recalculated, { afterPut: (saved) => ({ ...saved, services: saved.services.map((item) => item.id === KITCHEN_TEA.id
    ? { ...item, cost: 540, cost_to_pay: 540 } : item) }) });
  await moveTo(recalculated, 'big-1');
  const dropped = { current: smallVisit(82), puts: [] };
  moveYclients(dropped, { afterPut: (saved) => ({ ...saved, services: saved.services.filter((item) => item.id !== KITCHEN_TEA.id) }) });
  await assert.rejects(moveTo(dropped, 'big-1'), (error) => error.status === 409 && /не подтвердил итог операции/.test(error.message));
  const fewer = { current: smallVisit(83), puts: [] };
  moveYclients(fewer, { afterPut: (saved) => ({ ...saved, services: saved.services.map((item) => item.id === KITCHEN_TEA.id ? { ...item, amount: 1 } : item) }) });
  await assert.rejects(moveTo(fewer, 'big-1'), (error) => error.status === 409 && /не подтвердил итог операции/.test(error.message));
});

test('move within the same bath keeps the rental and all services unchanged', async () => {
  const state = { current: smallVisit(78), puts: [] };
  moveYclients(state, { catalog: [] });
  await moveTo(state, 'small', '18:00');
  assert.equal(state.puts.length, 1);
  assert.equal(state.puts[0].staff_id, small);
  assert.deepEqual(state.puts[0].services.map((item) => [item.id, item.amount, item.cost]), [[SMALL_3H, 1, 9000], [777, 2, 600]]);
});

const promoFirst = (tail) => (error) => error.status === 409 && error.message === `Сначала отмените акцию или скидку на аренду, затем ${tail}.`;
const kppPromo = { id: 501, status_id: 1, amount: 800, is_discount: true, program: { title: 'КПП 800' } };

test('move to another bath is refused before any write while a promo or a rental discount is applied', async () => {
  const promo = { current: smallVisit(80), puts: [] };
  moveYclients(promo, { loyalty: [kppPromo] });
  await assert.rejects(moveTo(promo, 'big-1'), promoFirst('перенесите запись'));
  assert.equal(promo.puts.length, 0);
  const discounted = { current: smallVisit(81, { services: [{ id: SMALL_3H, title: 'Аренда 3 ч', amount: 1, cost_per_unit: 9000,
    first_cost: 9000, manual_cost: 9000, discount: 10, cost: 8100, cost_to_pay: 8100 }, KITCHEN_TEA] }), puts: [] };
  moveYclients(discounted);
  await assert.rejects(moveTo(discounted, 'big-1'), promoFirst('перенесите запись'));
  assert.equal(discounted.puts.length, 0);
  const clean = { current: smallVisit(82), puts: [] };
  moveYclients(clean, { loyalty: [{ ...kppPromo, status_id: 2 }, { id: 502, status_id: 1, amount: 500, is_loyalty_withdraw: true, is_discount: false }] });
  await moveTo(clean, 'big-1');
  assert.equal(clean.puts.length, 1);
  const sameBath = { current: smallVisit(83), puts: [] };
  moveYclients(sameBath, { loyalty: [kppPromo] });
  await moveTo(sameBath, 'small', '18:00');
  assert.equal(sameBath.puts.length, 1);
});

test('replaceRental is refused before any write while a promo or a rental discount is applied', async () => {
  const promo = { current: { ...rentalRecord(84), visit_id: 984 }, puts: [] };
  moveYclients(promo, { loyalty: [kppPromo], catalog: [{ id: FIVE_HOURS, price_min: 12000, price_max: 12000 }] });
  await assert.rejects(changeJournal({ action: 'replaceRental', id: 84, version: journalVersion(promo.current), service: FIVE_HOURS }, owner),
    promoFirst('смените тариф'));
  assert.equal(promo.puts.length, 0);
  const discounted = { current: { ...rentalRecord(85), visit_id: 985 }, puts: [] };
  discounted.current.services = [{ ...discounted.current.services[0], discount: 500, cost: 5500 }];
  moveYclients(discounted, { catalog: [{ id: FIVE_HOURS, price_min: 12000, price_max: 12000 }] });
  await assert.rejects(changeJournal({ action: 'replaceRental', id: 85, version: journalVersion(discounted.current), service: FIVE_HOURS }, owner),
    promoFirst('смените тариф'));
  assert.equal(discounted.puts.length, 0);
  const plain = { current: { ...rentalRecord(86), visit_id: 986 }, puts: [] };
  moveYclients(plain, { catalog: [{ id: FIVE_HOURS, price_min: 12000, price_max: 12000 }] });
  await changeJournal({ action: 'replaceRental', id: 86, version: journalVersion(plain.current), service: FIVE_HOURS }, owner);
  assert.equal(plain.puts.length, 1);
});
