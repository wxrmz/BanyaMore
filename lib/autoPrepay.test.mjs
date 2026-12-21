import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autoPrepay, AUTO_PREPAY_AMOUNTS } from './yclientsAutoPrepay.ts';
import { bathDefinitions } from './yclientsConfig.ts';
import { invalidateYclientsReads } from './yclientsTransport.ts';
import { shiftIsoDate } from './adminDateRange.ts';
import { localDate } from './workerRecords.ts';

const originalDirectory = process.cwd();
const temporary = await mkdtemp(join(tmpdir(), 'banyamore-prepay-'));
process.chdir(temporary);
process.env.YCLIENTS_PARTNER_TOKEN = 'test-partner';
process.env.YCLIENTS_USER_TOKEN = 'test-integration';
const originalFetch = globalThis.fetch;
beforeEach(() => { invalidateYclientsReads(); globalThis.fetch = originalFetch; });
after(async () => { process.chdir(originalDirectory); globalThis.fetch = originalFetch; await rm(temporary, { recursive: true, force: true }); });

const date = shiftIsoDate(localDate(Date.now()), 1);
const CASH = { slug: 'account', account_id: 7, account: { title: 'Предоплата перевод на карту' }, is_applicable: true, applicable_amount: 9000 };
const visit = (staff_id, attendance, payments = [], day = date) => ({
  id: 61, visit_id: 900, staff_id, datetime: `${day}T03:00:00+10:00`, attendance, seance_length: 9000, technical_break_duration: 1800,
  services: [{ id: 1, amount: 1, cost: 9000 }], goods_transactions: [], finance_transactions: payments, documents: [{ id: 81, type_id: 7 }],
});
function fakeYclients(staff, { attendance = 0, payments = [], failPayment = 0, day = date, dropPaymentsOnPut = false } = {}) {
  const state = { attendance, payments: [...payments], calls: [] };
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const path = url.pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : null;
    state.calls.push(`${method} ${path}`);
    let data;
    if (path.startsWith('/record/')) data = visit(staff, state.attendance, state.payments, day);
    else if (path.startsWith('/visits/') && method === 'PUT') { state.attendance = body.attendance; if (dropPaymentsOnPut) state.payments = []; data = {}; }
    else if (path.endsWith('/sale/81') && method === 'GET') data = { state: { items: [{ cost_to_pay_total: 9000 }], payment_transactions: [], loyalty_transactions: [] }, payment_methods: [CASH] };
    else if (path.endsWith('/sale/81/payment') && method === 'POST') {
      if (state.failPayment-- > 0) return Response.json({ success: false, meta: { message: 'Ошибка кассы' } }, { status: 500 });
      state.payments.push({ id: 5, amount: body.payment.amount, account: { title: 'Предоплата перевод на карту' } });
      state.paid = body.payment;
      data = { state: {} };
    } else assert.fail(`${method} ${path}`);
    return Response.json({ success: true, data });
  };
  state.failPayment = failPayment;
  return state;
}
const staffOf = (id) => bathDefinitions.find((bath) => bath.id === id).staffId;

test('autoPrepay ставит «Подтвердил», затем платит 3000 за Малую баню', async () => {
  const state = fakeYclients(staffOf('small'));
  const result = await autoPrepay(61, 'owner');
  assert.deepEqual(result, { confirmed: 'done', payment: 'done', amount: 3000 });
  const put = state.calls.findIndex((call) => call.startsWith('PUT /visits/'));
  const pay = state.calls.findIndex((call) => call.endsWith('/sale/81/payment'));
  assert.ok(put >= 0 && pay > put);
  assert.deepEqual(state.paid, { method: { slug: 'account', account_id: 7 }, amount: 3000 });
});

test('суммы Больших бань — по 3500', async () => {
  assert.deepEqual(AUTO_PREPAY_AMOUNTS, { small: 3000, 'big-1': 3500, 'big-2': 3500 });
  for (const bath of ['big-1', 'big-2']) {
    invalidateYclientsReads();
    const state = fakeYclients(staffOf(bath));
    await autoPrepay(61, 'owner');
    assert.equal(state.paid.amount, 3500);
  }
});

test('повтор после проведённой предоплаты не платит второй раз', async () => {
  const state = fakeYclients(staffOf('small'), { attendance: 2, payments: [{ id: 5, amount: 3000, account: { title: 'Предоплата перевод на карту' } }] });
  assert.deepEqual(await autoPrepay(61, 'owner'), { confirmed: 'already', payment: 'already', amount: 3000 });
  assert.ok(!state.calls.some((call) => call.endsWith('/payment') || call.startsWith('PUT')));
});

test('обрыв после шага 1 называет пройденный шаг, повтор доплачивает без смены статуса', async () => {
  const state = fakeYclients(staffOf('small'), { failPayment: 1 });
  await assert.rejects(autoPrepay(61, 'owner'), /^JournalError: Статус «Подтвердил» установлен \(шаг 1 из 2\)|Статус «Подтвердил» установлен \(шаг 1 из 2\)/);
  invalidateYclientsReads();
  state.calls.length = 0;
  assert.deepEqual(await autoPrepay(61, 'owner'), { confirmed: 'already', payment: 'done', amount: 3000 });
  assert.ok(!state.calls.some((call) => call.startsWith('PUT')));
});

test('КПП уменьшает стоимость визита и остаток к оплате (форма счёта как в YCLIENTS 14.12.2026)', async () => {
  const { invoiceTotals } = await import('./yclientsPayments.ts');
  const sale = (payments, applicable) => ({
    state: { items: [{ cost_to_pay_total: 7500 }, { cost_to_pay_total: 1000 }],
      loyalty_transactions: [{ loyalty_program: { title: 'ВОЗВРАТ 200 КПП' }, amount: 200, status_id: 1 }],
      payment_transactions: payments.map((amount) => ({ amount })) },
    payment_methods: applicable === undefined ? [] : [{ slug: 'account', is_applicable: true, applicable_amount: applicable }],
  });
  assert.deepEqual(invoiceTotals(sale([3000])), { total: 8300, paid: 3000, balance: 5300 });
  assert.deepEqual(invoiceTotals(sale([3000], 5300)), { total: 8300, paid: 3000, balance: 5300 });
  assert.deepEqual(invoiceTotals(sale([3000, 5300], 0)), { total: 8300, paid: 8300, balance: 0 });
});

test('без КПП и оплат остаток равен стоимости', async () => {
  const { invoiceTotals } = await import('./yclientsPayments.ts');
  assert.deepEqual(invoiceTotals({ state: { items: [{ cost_to_pay_total: 6000 }], loyalty_transactions: [], payment_transactions: [] }, payment_methods: [] }),
    { total: 6000, paid: 0, balance: 6000 });
});

test('админ не может запустить автопредоплату по закрытому дню: статус не меняется', async () => {
  const state = fakeYclients(staffOf('small'), { day: shiftIsoDate(localDate(Date.now()), -5) });
  await assert.rejects(autoPrepay(61, 'admin'));
  assert.ok(!state.calls.some((call) => call.startsWith('PUT') || call.endsWith('/payment')));
});

test('если у визита уже есть другая оплата, автопредоплата отказывает до смены статуса', async () => {
  const state = fakeYclients(staffOf('small'), { payments: [{ id: 9, amount: 2000, account: { title: 'Безналичный расчёт' } }] });
  await assert.rejects(autoPrepay(61, 'owner'), /уже есть оплата/);
  assert.ok(!state.calls.some((call) => call.startsWith('PUT') || call.endsWith('/payment')));
});

test('обрыв оплаты при уже стоявшем «Подтвердил» не пишет, что статус установлен', async () => {
  fakeYclients(staffOf('small'), { attendance: 2, failPayment: 1 });
  await assert.rejects(autoPrepay(61, 'owner'), (error) => {
    assert.match(error.message, /Статус «Подтвердил» уже стоял \(шаг 1 из 2\)/);
    assert.doesNotMatch(error.message, /установлен/);
    return true;
  });
});

test('если после смены статуса YCLIENTS не показывает прежнюю предоплату, второй раз не платим', async () => {
  const state = fakeYclients(staffOf('small'), { payments: [{ id: 5, amount: 3000, account: { title: 'Предоплата перевод на карту' } }], dropPaymentsOnPut: true });
  await assert.rejects(autoPrepay(61, 'owner'), /прежн/);
  assert.ok(!state.calls.some((call) => call.endsWith('/payment')));
});

const KPP_TYPES = [{ id: 11, title: 'ВОЗВРАТ 200 КПП', salon_group_id: 5 }, { id: 12, title: 'ВОЗВРАТ 400 КПП', salon_group_id: 5 }, { id: 13, title: 'Скидка постоянного гостя', salon_group_id: 5 }];
const kppMethod = (title, card, program = 31, is_applicable = true) => ({ slug: 'loyalty_program', loyalty_program_id: program, loyalty_program: { id: program, title }, loyalty_card_id: card, is_applicable });

test('kppPromoOptions: все типы-номиналы, у имеющихся — карта и акция из применимого метода', async () => {
  const { kppPromoOptions } = await import('./yclientsPayments.ts');
  const options = kppPromoOptions(KPP_TYPES, new Set([12]), [kppMethod('ВОЗВРАТ 400 КПП', 77, 32), kppMethod('ВОЗВРАТ 200 КПП', 78, 33, false)]);
  assert.deepEqual(options, [
    { typeId: 11, title: 'ВОЗВРАТ 200 КПП', owned: false },
    { typeId: 12, title: 'ВОЗВРАТ 400 КПП', owned: true, cardId: 77, programId: 32 },
  ]);
});

function fakeLoyalty({ owned = [], noMethods = false, attendance = 0, paid = 0 } = {}) {
  const state = { owned: [...owned], calls: [], issued: null, saleApplied: null };
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const path = url.pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : null;
    state.calls.push(`${method} ${path}`);
    let data;
    if (path.startsWith('/record/')) data = { ...visit(staffOf('small'), 0), attendance, client: { phone: '+79990001122' } };
    else if (path.startsWith('/loyalty/card_types/salon/')) data = KPP_TYPES;
    else if (path.startsWith('/loyalty/cards/79990001122/5/')) data = state.owned.map((type_id) => ({ id: 70 + type_id, type_id }));
    else if (path.startsWith('/loyalty/cards/') && method === 'POST') { state.issued = body; state.owned.push(body.loyalty_card_type_id); data = {}; }
    else if (path.endsWith('/sale/81') && method === 'GET') data = { state: { items: [{ cost_to_pay_total: 9000 }], payment_transactions: paid ? [{ id: 5, amount: paid }] : [], loyalty_transactions: [] },
      payment_methods: noMethods ? [CASH] : [CASH, ...state.owned.map((type) => kppMethod(KPP_TYPES.find((item) => item.id === type).title, 70 + type, 30 + type))] };
    else if (path.endsWith('/sale/81/payment') && method === 'POST') { state.saleApplied = body.payment.method; data = { state: {} }; }
    else assert.fail(`${method} ${path}`);
    return Response.json({ success: true, data });
  };
  return state;
}

test('grantPromo: карты нет — сначала выдаёт карту, затем применяет акцию через счёт визита, а не через запись', async () => {
  const { checkoutState, changeVisitPayment } = await import('./yclientsPayments.ts');
  const state = fakeLoyalty();
  const { version } = await checkoutState(61, 'owner');
  invalidateYclientsReads();
  await changeVisitPayment({ action: 'grantPromo', id: 61, version, typeId: 11 }, 'owner');
  assert.deepEqual(state.issued, { loyalty_card_type_id: 11, phone: 79990001122 });
  assert.deepEqual(state.saleApplied, { slug: 'loyalty_program', loyalty_program_id: 41, loyalty_card_id: 81 });
  assert.ok(!state.calls.some((call) => call.includes('/visit/loyalty/')));
  assert.ok(state.calls.findIndex((call) => call.startsWith('POST /loyalty/cards/')) < state.calls.findIndex((call) => call.endsWith('/sale/81/payment')));
});

test('grantPromo: карта уже есть — не выдаёт вторую, только применяет', async () => {
  const { checkoutState, changeVisitPayment } = await import('./yclientsPayments.ts');
  const state = fakeLoyalty({ owned: [12] });
  const { version } = await checkoutState(61, 'owner');
  invalidateYclientsReads();
  await changeVisitPayment({ action: 'grantPromo', id: 61, version, typeId: 12 }, 'owner');
  assert.equal(state.issued, null);
  assert.deepEqual(state.saleApplied, { slug: 'loyalty_program', loyalty_program_id: 42, loyalty_card_id: 82 });
});

test('grantPromo: без акции в счёте текст говорит, выдана карта или уже была', async () => {
  const { checkoutState, changeVisitPayment } = await import('./yclientsPayments.ts');
  for (const [owned, start] of [[[12], 'Карта уже есть, но'], [[], 'Карта выдана, но']]) {
    fakeLoyalty({ owned, noMethods: true });
    const { version } = await checkoutState(61, 'owner');
    invalidateYclientsReads();
    await assert.rejects(changeVisitPayment({ action: 'grantPromo', id: 61, version, typeId: 12 }, 'owner'),
      (error) => error.status === 409 && error.message === `${start} YCLIENTS не предложил акцию для записи. Откройте запись заново.`);
    invalidateYclientsReads();
  }
});

test('grantPromo после предоплаты: применяет акцию через счёт визита, как окно оплаты YCLIENTS', async () => {
  const { checkoutState, changeVisitPayment } = await import('./yclientsPayments.ts');
  const state = fakeLoyalty({ owned: [12], paid: 3500 });
  const { version } = await checkoutState(61, 'owner');
  invalidateYclientsReads();
  await changeVisitPayment({ action: 'grantPromo', id: 61, version, typeId: 12 }, 'owner');
  assert.deepEqual(state.saleApplied, { slug: 'loyalty_program', loyalty_program_id: 42, loyalty_card_id: 82 });
});

test('issueCard: «Добавить клиенту» выдаёт только карту, к записи не применяет; вторую не выдаёт', async () => {
  const { checkoutState, changeVisitPayment } = await import('./yclientsPayments.ts');
  const state = fakeLoyalty();
  const { version } = await checkoutState(61, 'owner');
  invalidateYclientsReads();
  await changeVisitPayment({ action: 'issueCard', id: 61, version, typeId: 11 }, 'owner');
  assert.deepEqual(state.issued, { loyalty_card_type_id: 11, phone: 79990001122 });
  assert.equal(state.saleApplied, null);
  invalidateYclientsReads();
  fakeLoyalty({ owned: [11] });
  const again = await checkoutState(61, 'owner');
  invalidateYclientsReads();
  await assert.rejects(changeVisitPayment({ action: 'issueCard', id: 61, version: again.version, typeId: 11 }, 'owner'),
    (error) => error.status === 409 && /уже есть/.test(error.message));
  invalidateYclientsReads();
});

test('grantPromo после «Пришёл» применяется; при «Не пришёл» визит закрыт', async () => {
  const { checkoutState, changeVisitPayment } = await import('./yclientsPayments.ts');
  const state = fakeLoyalty({ owned: [12], attendance: 1 });
  const { version } = await checkoutState(61, 'owner');
  invalidateYclientsReads();
  await changeVisitPayment({ action: 'grantPromo', id: 61, version, typeId: 12 }, 'owner');
  assert.deepEqual(state.saleApplied, { slug: 'loyalty_program', loyalty_program_id: 42, loyalty_card_id: 82 });
  invalidateYclientsReads();
  fakeLoyalty({ owned: [12], attendance: -1 });
  const closed = await checkoutState(61, 'owner');
  invalidateYclientsReads();
  await assert.rejects(changeVisitPayment({ action: 'grantPromo', id: 61, version: closed.version, typeId: 12 }, 'owner'), (error) => error.status === 409);
  invalidateYclientsReads();
});
