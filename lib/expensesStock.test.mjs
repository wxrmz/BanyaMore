import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changeExpense, dailyCashAfterExpenses, expensesView } from './yclientsExpenses.ts';
import { createReceipt, deleteReceipt } from './yclientsStock.ts';
import { bathDefinitions } from './yclientsConfig.ts';
import { invalidateYclientsReads } from './yclientsTransport.ts';

const originalDirectory = process.cwd();
const temporary = await mkdtemp(join(tmpdir(), 'banyamore-expenses-stock-'));
process.chdir(temporary);
process.env.YCLIENTS_PARTNER_TOKEN = 'test-partner';
process.env.YCLIENTS_USER_TOKEN = 'test-integration';
const originalFetch = globalThis.fetch;
const noNetwork = async () => { throw new Error('Network is disabled in tests.'); };

beforeEach(() => { invalidateYclientsReads(); globalThis.fetch = noNetwork; });
after(async () => { process.chdir(originalDirectory); globalThis.fetch = originalFetch; await rm(temporary, { recursive: true, force: true }); });

const mockYclients = (handler) => {
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    assert.equal(url.hostname, 'api.yclients.com');
    const data = await handler(url.pathname.replace('/api/v1', ''), init?.method ?? 'GET', init?.body ? JSON.parse(init.body) : null);
    return Response.json({ success: true, data });
  };
};
const atVladivostok = (t, iso) => t.mock.timers.enable({ apis: ['Date'], now: Date.parse(iso) });
const references = (path) => {
  if (path.startsWith('/references/expenses/')) return [{ id: 3, title: 'ЗП персонал' }, { id: 253311, title: 'Такси' }];
  if (path.startsWith('/accounts/')) return [{ id: 4, title: 'Наличные' }, { id: 5, title: 'Безналичная оплата' }];
  return undefined;
};

test('cash left = whole-day income of the same cash minus its expenses up to the row', () => {
  const cash = { id: 4 }, other = { id: 5 };
  const left = dailyCashAfterExpenses([
    { id: 1, date: '2026-12-12 10:00:00', account: cash, amount: -500, expense: { id: 253311 } },
    { id: 2, date: '2026-12-12 11:00:00', account: cash, amount: -200, expense: { id: 253311 } },
    { id: 3, date: '2026-12-12 18:00:00', account: cash, amount: 1000 },
    { id: 4, date: '2026-12-12 19:00:00', account: cash, amount: -100.5, expense: { id: 777, title: 'Закупка товаров' } },
    { id: 5, date: '2026-12-12 12:00:00', account: other, amount: -50 },
    { id: 6, date: '2026-12-12 13:00:00', account: cash, amount: -300, expense: { title: 'Перемещение между кассами' } },
    { id: 7, date: '2026-12-11 20:00:00', account: cash, amount: 5000 },
    { id: 8, date: '2026-12-12 14:00:00', account: cash, amount: 900, deleted: true },
    { id: 2, date: '2026-12-12 11:00:00', account: cash, amount: -200, expense: { id: 253311 } },
  ]);
  assert.equal(left.get(1), 500);
  assert.equal(left.get(2), 300);
  assert.equal(left.get(4), 199.5);
  assert.equal(left.get(5), -50);
  assert.equal(left.has(6), false);
  const night = dailyCashAfterExpenses([
    { id: 10, date: '2026-12-12T00:16:00+10:00', account: cash, amount: -3600 },
    { id: 11, date: '2026-12-12 23:59:00', account: cash, amount: 5000 },
    { id: 12, date: '2026-12-13 00:01:00', account: cash, amount: 9000 },
  ]);
  assert.equal(night.get(10), 1400);
});

test('expense for yesterday 00:16 is saved with that local date and shown as yesterday on 13.12', async (t) => {
  atVladivostok(t, '2026-12-13T01:48:00+10:00');
  const sent = [];
  const stored = [{ id: 50, date: '2026-12-12 22:00:00', account: { id: 4, title: 'Наличные' }, amount: 5000 }];
  mockYclients((path, method, body) => {
    const reference = references(path);
    if (reference) return reference;
    if (method === 'POST' && path.startsWith('/finance_transactions/')) {
      sent.push(body);
      const row = { id: 60 + sent.length, date: body.date.replace(' ', 'T') + '+0400', amount: body.amount, comment: body.comment,
        account: { id: body.account_id, title: 'Наличные' }, expense: { id: body.expense_id, title: 'ЗП персонал' } };
      stored.push(row);
      return row;
    }
    if (path.startsWith('/transactions/')) return stored;
    if (path.startsWith('/user/permissions/')) return { finances: { finances_accounts_banalce_access: true } };
    assert.fail(`${method} ${path}`);
  });
  await changeExpense({ action: 'addExpense', article: '3', account: '4', date: '2026-12-12', time: '00:16', amount: '3600', comment: 'Смена' }, 'test');
  assert.deepEqual(sent, [{ expense_id: 3, account_id: 4, amount: -3600, date: '2026-12-11 18:16:00', comment: 'Смена' }]);
  await assert.rejects(changeExpense({ action: 'addExpense', article: '3', account: '4', date: '2026-12-11', time: '23:00', amount: '1' }, 'test'), /сегодня или вчера/);
  await assert.rejects(changeExpense({ action: 'addExpense', article: '3', account: '4', date: '2026-12-12', time: '24:16', amount: '1' }, 'test'), /время/);
  assert.equal(sent.length, 1);

  invalidateYclientsReads();
  const view = await expensesView();
  assert.equal(view.history.length, 1);
  const [row] = view.history;
  assert.equal(row.article, 'ЗП персонал');
  assert.equal(row.account, 'Наличные');
  assert.equal(row.amount, -3600);
  assert.equal(row.date, '2026-12-11T18:16:00+0400');
  assert.equal(row.cashLeft, 1400);
  assert.equal(row.deleteCandidate, false);
});

test('expense amount keeps kopeks and rejects fractions of a kopek', async (t) => {
  atVladivostok(t, '2026-12-13T10:00:00+10:00');
  const sent = [];
  let reply = (body) => ({ id: sent.length, date: body.date.replace(' ', 'T') + '+0400', amount: body.amount, account: { id: body.account_id } });
  mockYclients((path, method, body) => {
    const reference = references(path);
    if (reference) return reference;
    if (method === 'POST' && path.startsWith('/finance_transactions/')) { sent.push(body); return reply(body); }
    assert.fail(`${method} ${path}`);
  });
  const expense = (amount) => changeExpense({ action: 'addExpense', article: 3, account: 4, date: '2026-12-13', time: '09:30', amount }, 'test');
  await expense('12,35');
  await expense('0.5');
  assert.deepEqual(sent.map((body) => body.amount), [-12.35, -0.5]);
  for (const wrong of ['12,345', '0', '-5', '1 000', '']) await assert.rejects(expense(wrong), /сумм/i);
  assert.equal(sent.length, 2);
  reply = (body) => ({ id: 9, date: body.date.replace(' ', 'T') + '+0400', amount: -12, account: { id: 4 } });
  await assert.rejects(expense('12,35'), (error) => error.status === 409);
});

const staff = bathDefinitions.find((bath) => bath.id === 'small')?.staffId ?? 1;
function stockMock({ partial = false } = {}) {
  const state = { operations: 0, added: [], lines: [], finance: [], puts: [] };
  mockYclients((path, method, body) => {
    const reference = references(path);
    if (reference) return reference;
    if (path.startsWith('/goods/')) return [
      { good_id: 1, title: 'Харбин', cost: 120, actual_amounts: [{ storage_id: 3, amount: 10 }] },
      { good_id: 2, title: 'Веник берёзовый', cost: 300, actual_amounts: [{ storage_id: 3, amount: 4 }] },
    ];
    if (path.startsWith('/storages/transactions/')) return [];
    if (path.startsWith('/storages/')) return [{ id: 3, title: 'Основной склад' }];
    if (path.startsWith('/services/') || path.startsWith('/service_categories/')) return [];
    if (path.startsWith('/staff/')) return [{ id: staff, name: 'Малая баня' }];
    if (path.startsWith('/user/permissions/')) return { storages: { storages_create_transactions_buy_access: true } };
    if (path.startsWith('/storage_operations/operation/')) {
      state.operations++;
      const rows = body.goods_transactions.map((row, index) => ({ ...row, id: 100 + index, amount: row.amount }));
      state.lines = partial ? rows.slice(0, 1) : rows;
      if (body.is_paid) {
        const total = body.goods_transactions.reduce((sum, row) => sum + Math.round(row.cost * 100), 0);
        state.finance = [{ id: 88, amount: -total / 100, account: { id: body.account_id }, expense: { id: 1 }, date: '2026-12-13T00:19:00+10:00' }];
      }
      return { document: { id: 78, number: 2551490675 } };
    }
    if (method === 'POST' && path.startsWith('/storage_operations/goods_transactions/')) {
      const row = { ...body, id: 200 + state.added.length };
      state.added.push(body);
      state.lines.push(row);
      return row;
    }
    if (method === 'DELETE' && path.startsWith('/storage_operations/goods_transactions/')) {
      const id = Number(path.split('/').pop());
      state.lines = state.lines.filter((row) => row.id !== id);
      return undefined;
    }
    if (path.includes('/documents/goods_transactions/')) return state.lines;
    if (path.includes('/documents/finance_transactions/')) return state.finance;
    if (path.endsWith('/78')) return { id: 78, type_id: 3, storage_id: 3 };
    if (path.startsWith('/finance_transactions/')) {
      if (method === 'PUT') { state.puts.push(body); state.finance[0] = { ...state.finance[0], amount: body.amount }; }
      return state.finance[0];
    }
    assert.fail(`${method} ${path}`);
  });
  return state;
}
const items = [{ id: 1, quantity: '6', price: '85.50' }, { id: 2, quantity: '2', price: '150' }];

test('paid receipt: one document and one write-off even on repeated and parallel submit', async (t) => {
  atVladivostok(t, '2026-12-13T00:19:00+10:00');
  const state = stockMock();
  const requestId = '55555555-5555-4555-8555-555555555555';
  const body = { requestId, date: '2026-12-12', time: '23:40', storage: '3', staff: String(staff), paid: true, account: '4', items, comment: 'Поставка' };
  const [first, second] = await Promise.allSettled([createReceipt(body, 'test'), createReceipt(body, 'test')]);
  assert.equal(first.status, 'fulfilled');
  assert.match(second.reason?.message ?? '', /уже обрабатывается/);
  await createReceipt(body, 'test');
  await createReceipt({ requestId }, 'test');
  assert.equal(state.operations, 1);
  assert.equal(state.added.length, 0);
  assert.equal(state.finance.length, 1);
  assert.equal(state.finance[0].amount, -813);
  assert.equal(state.finance[0].account.id, 4);

  await deleteReceipt({ action: 'deleteReceiptItem', requestId, transaction: 101 }, 'test');
  assert.deepEqual(state.puts.map((put) => [put.amount, put.date]), [[-513, '2026-12-12 18:19:00']]);
});

test('unpaid receipt confirmed only in part continues the same document without a second operation', async (t) => {
  atVladivostok(t, '2026-12-13T00:19:00+10:00');
  const state = stockMock({ partial: true });
  const requestId = '66666666-6666-4666-8666-666666666666';
  const body = { requestId, date: '2026-12-13', time: '00:10', storage: '3', staff: String(staff), paid: false, items: items.map((item) => ({ ...item, price: '' })) };
  await createReceipt(body, 'test');
  assert.equal(state.operations, 1);
  assert.deepEqual(state.added.map((row) => [row.good_id, row.amount, row.document_id]), [[2, 2, 78]]);
  assert.deepEqual(state.finance, []);
  await createReceipt(body, 'test');
  assert.equal(state.operations, 1);
  assert.equal(state.added.length, 1);
});
