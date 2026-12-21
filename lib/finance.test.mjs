import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFinanceReport, cellSumOf, operationsForCell, resolveMapping, vladivostokDateTimeOf } from './finance/engine.ts';
import { inflateRawSync } from 'node:zlib';
import { crc32, financeReportToXlsx, financeWorkbookFiles } from './finance/excel.ts';
import { financeSheet, sheetTitle } from './finance/sheet.ts';
import { applyMappingAction, normalizeMappingStore } from './finance/mappingActions.ts';

const CASH = { id: 1, title: 'Наличные', is_cash: true };
const CARD = { id: 2, title: 'Безналичная оплата', is_cash: false };
const BANK = { id: 3, title: 'ОБЩАЯ КАССА БЕЗНАЛ.', is_cash: false };
let nextId = 100;
const tx = (fields) => ({ id: nextId++, date: '2026-09-15T06:00:00+0400', account: CASH, comment: '', record_id: 0, ...fields });
const service = (amount, account = CASH, extra = {}) => tx({ amount, account, expense: { id: 5, title: 'Оказание услуг' }, sold_item_type: 'service', sold_item_id: 20671200, record_id: 1, ...extra });
const expense = (articleId, amount, extra = {}) => tx({ amount, expense: { id: articleId, title: `Статья ${articleId}` }, ...extra });

const build = (transactions, { store, records = new Map(), from = '2026-09-01', to = '2026-09-30' } = {}) =>
  buildFinanceReport({ from, to, transactions, records, mapping: resolveMapping(store ? normalizeMappingStore(store) : undefined) });
const row = (report, key) => report.blocks.flatMap((block) => block.rows).find((item) => item.key === key);

test('signs: income adds to revenue, expenses are shown positive, refunds reduce them', () => {
  const report = build([
    service(1000),
    service(-200),
    expense(253305, -500),
    expense(253305, 120),
  ]);
  assert.deepEqual(
    { cash: row(report, 'revenue.big_bath').cash, total: row(report, 'revenue.big_bath').total },
    { cash: 800, total: 800 },
  );
  assert.equal(row(report, 'fixed.stoker_salary').total, 380);
  assert.equal(report.totals.fixed.total, 380);
  assert.equal(report.totals.balance.total, 420);
});

test('cash/cashless comes from the account, with account and article overrides', () => {
  const transactions = [service(1000, CASH), service(700, CARD), expense(267519, -300, { account: BANK }), expense(267519, -50, { account: CASH })];
  let report = build(transactions);
  assert.deepEqual([row(report, 'revenue.big_bath').cash, row(report, 'revenue.big_bath').cashless], [1000, 700]);
  assert.deepEqual([row(report, 'fixed.products').cash, row(report, 'fixed.products').cashless], [50, 300]);

  report = build(transactions, { store: { accounts: { 2: 'cash' }, articles: { 267519: { row: 'fixed.products', payment: 'cashless' } } } });
  assert.deepEqual([row(report, 'revenue.big_bath').cash, row(report, 'revenue.big_bath').cashless], [1700, 0]);
  assert.deepEqual([row(report, 'fixed.products').cash, row(report, 'fixed.products').cashless], [0, 350]);
});

test('comment rules split one article between rows («карт» в комментарии → карта)', () => {
  const report = build([
    expense(267966, -65779, { account: BANK, comment: 'Кредит КАРТА 1000000' }),
    expense(267966, -107777, { account: BANK, comment: 'кредит 2500000' }),
    expense(267966, -100, { account: BANK }),
  ]);
  assert.equal(row(report, 'credit.company_card').cashless, 65779);
  assert.equal(row(report, 'credit.company_loan').cashless, 107877);
  assert.equal(report.totals.credit.total, 173656);
});

test('unknown articles and unknown sold items go to the unmapped block and stay in the balance', () => {
  const report = build([
    service(1000),
    expense(999999, -400),
    tx({ amount: 250, expense: { id: 5, title: 'Оказание услуг' }, sold_item_type: 'service', sold_item_id: 1, record_id: 7 }),
  ]);
  assert.equal(report.unmapped.rows.length, 2);
  assert.equal(report.totals.unmapped.total, -150);
  assert.equal(report.totals.revenue.total, 1000);
  assert.equal(report.totals.balance.total, 850);
  assert.deepEqual(operationsForCell(report, 'unmapped').map((op) => op.amount).sort((a, b) => a - b), [-400, 250]);
  assert.equal(report.articles.find((article) => article.id === '999999').status, 'unmapped');
});

test('internal transfers are excluded: article 10 and paired operations without an article', () => {
  const at = '2026-09-10T10:00:00+0400';
  const report = build([
    tx({ amount: 5000, expense: { id: 10, title: 'Пополнение счета' } }),
    tx({ amount: -31000, date: at, account: CASH, expense: { id: '', title: '' } }),
    tx({ amount: 31000, date: at, account: BANK, expense: { id: '', title: '' } }),
    tx({ amount: -700, expense: { id: '', title: '' } }),
  ]);
  assert.equal(report.excluded.transfers, 3);
  assert.equal(report.totals.revenue.total, 0);
  assert.equal(report.totals.unmapped.total, -700);
});

test('duplicates by operation id and deleted operations are not counted', () => {
  const first = service(1000);
  const report = build([first, { ...first }, service(500, CASH, { deleted: true })]);
  assert.equal(report.totals.revenue.total, 1000);
  assert.deepEqual([report.excluded.duplicates, report.excluded.deleted], [1, 1]);
});

test('period boundaries use Asia/Vladivostok, not the +0400 offset of the API', () => {
  assert.equal(vladivostokDateTimeOf('2026-09-30T18:30:00+0400'), '2026-10-01 00:30');
  const lateSeptember = service(100, CASH, { date: '2026-09-30T17:50:00+0400' });
  const earlyOctober = service(200, CASH, { date: '2026-09-30T18:30:00+0400' });
  const earlySeptember = service(400, CASH, { date: '2026-08-31T20:00:00+0400' });
  const september = build([lateSeptember, earlyOctober, earlySeptember]);
  assert.equal(september.totals.revenue.total, 500);
  assert.equal(september.excluded.outOfPeriod, 1);
  const october = build([lateSeptember, earlyOctober, earlySeptember], { from: '2026-10-01', to: '2026-10-31' });
  assert.equal(october.totals.revenue.total, 200);
});

test('goods sales are resolved through the record, certificates by article', () => {
  const records = new Map([[42, { id: 42, goods_transactions: [{ id: 555, good_id: 37717598, title: 'Веник' }] }]]);
  const report = build([
    tx({ amount: 700, account: CARD, expense: { id: 7, title: 'Продажа товаров' }, sold_item_type: 'goods_transaction', sold_item_id: 555, record_id: 42 }),
    tx({ amount: 3000, expense: { id: 12, title: 'Продажа сертификатов' }, sold_item_type: 'goods_transaction', sold_item_id: 9 }),
  ], { records });
  assert.equal(row(report, 'revenue.brooms').cashless, 700);
  assert.equal(row(report, 'revenue.certificates').cash, 3000);
  assert.equal(report.items.find((item) => item.key === 'good:37717598').title, 'Веник');
});

test('owner item override moves a service to a custom row; totals follow the formulas', () => {
  const store = { customRows: [{ key: 'revenue.custom_tea', title: 'Чай', block: 'revenue' }], items: { 'service:20671200': 'revenue.custom_tea' } };
  const report = build([service(1000), expense(267519, -300), expense(255804, -100), expense(276873, -50, { account: BANK })], { store });
  assert.equal(row(report, 'revenue.custom_tea').total, 1000);
  assert.equal(row(report, 'revenue.big_bath').total, 0);
  const totals = report.totals;
  assert.equal(totals.expenses.total, totals.fixed.total + totals.variable.total + totals.credit.total);
  assert.equal(totals.beforeCredit.total, 1000 - 300 - 100);
  assert.equal(totals.balance.total, 1000 - 450);
  assert.deepEqual([totals.balance.cash, totals.balance.cashless], [600, -50]);
});

test('mapping actions validate input and refuse duplicate categories', () => {
  const store = normalizeMappingStore({});
  assert.match(applyMappingAction(store, { type: 'addRow', block: 'fixed', title: 'Зп подрядчика' }), /уже есть/);
  assert.equal(applyMappingAction(store, { type: 'addRow', block: 'variable', title: 'Сауна-инвентарь' }), null);
  const custom = store.customRows[0].key;
  assert.equal(applyMappingAction(store, { type: 'setArticle', articleId: '334254', row: custom, commentRules: [{ contains: 'веник', row: 'variable.goods_purchase' }] }), null);
  assert.match(applyMappingAction(store, { type: 'removeRow', key: custom }), /используется/);
  assert.match(applyMappingAction(store, { type: 'setArticle', articleId: '../x', row: custom }), /ID/);
  assert.match(applyMappingAction(store, { type: 'setArticle', articleId: '1', row: 'nope' }), /строка/);
  assert.match(applyMappingAction(store, { type: 'setItem', itemKey: 'service:1', row: 'x'.repeat(300) }), /строка/);
  assert.equal(applyMappingAction(store, { type: 'setAccount', accountId: '2668094', payment: 'cashless' }), null);
  assert.equal(resolveMapping(store).articles['334254'].status, 'confirmed');
});

test('every cell equals the sum of its drill-down operations', () => {
  const report = build([
    service(1000), service(-200, CARD), expense(253305, -500), expense(253305, 120, { account: CARD }),
    expense(267966, -300, { account: BANK, comment: 'карта' }), expense(999999, -400), expense(255804, -70),
  ]);
  const cells = [
    ...report.blocks.flatMap((block) => [...block.rows.map((item) => [`row:${item.key}`, item]), [`block:${block.id}`, block.totals]]),
    ...report.unmapped.rows.map((item) => [item.key, item]),
    ['unmapped', report.unmapped.totals],
    ...Object.entries(report.totals).map(([key, value]) => [`total:${key}`, value]),
  ];
  for (const [cell, value] of cells) {
    for (const payment of ['cash', 'cashless', 'all']) {
      assert.equal(cellSumOf(report, cell, operationsForCell(report, cell, payment)), payment === 'all' ? value.total : value[payment], `${cell} ${payment}`);
    }
  }
});

const unzip = (buffer) => {
  const files = new Map();
  for (let at = 0; buffer.readUInt32LE(at) === 0x04034b50;) {
    const size = buffer.readUInt32LE(at + 18);
    const nameLength = buffer.readUInt16LE(at + 26);
    const name = buffer.subarray(at + 30, at + 30 + nameLength).toString('utf8');
    const data = inflateRawSync(buffer.subarray(at + 30 + nameLength, at + 30 + nameLength + size));
    assert.equal(crc32(data), buffer.readUInt32LE(at + 14));
    files.set(name, data.toString('utf8'));
    at += 30 + nameLength + size;
  }
  return files;
};

test('Excel export is a valid xlsx zip with well-formed, escaped XML', () => {
  const nasty = 'a <b> & "c" \u0001';
  const report = build([service(1000), expense(253305, -500, { comment: nasty }), expense(999999, -1, { expense: { id: 999999, title: '<x&y>' } })]);
  const files = unzip(financeReportToXlsx(report, build([service(300)], { from: '2026-08-01', to: '2026-08-31' })));
  assert.deepEqual([...files.keys()], financeWorkbookFiles(report).map(([name]) => name));
  for (const xml of files.values()) {
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'));
    assert.ok(!/[\u0000-\u0008]/.test(xml));
    const stack = [];
    for (const [, close, name, selfClose] of xml.matchAll(/<(\/?)([A-Za-z_:]+)[^>]*?(\/?)>/g)) {
      if (name === 'xml' || selfClose) continue;
      if (close) assert.equal(stack.pop(), name);
      else stack.push(name);
    }
    assert.deepEqual(stack, []);
  }
  const operations = files.get('xl/worksheets/sheet2.xml');
  assert.ok(operations.includes('a &lt;b&gt; &amp; &quot;c&quot; ') && !operations.includes(nasty) && !operations.includes('<x&y>'));
});

test('mapping store from disk drops malformed entries instead of crashing the report', () => {
  const store = normalizeMappingStore({ articles: { 5: null, 9: { row: 7 }, 1: { row: 'fixed.water', payment: 'bitcoin', commentRules: [null, { contains: 'x', row: 'fixed.taxi' }] } }, items: { 'service:1': 5, bad: 'fixed.water' } });
  assert.deepEqual(store.articles, { 1: { row: 'fixed.water', commentRules: [{ contains: 'x', row: 'fixed.taxi' }] } });
  assert.deepEqual(store.items, {});
  assert.equal(build([expense(1, -10)], { store }).totals.fixed.total, 10);
});

test('owner decisions 06.12: coal, brooms purchase, cola, tea in kitchen, bath goods row', () => {
  const report = build([
    expense(334479, -16200),
    expense(334254, -40000, { account: BANK }),
    expense(2, -6110, { comment: 'Кола' }),
    expense(2, -1000, { comment: 'губки' }),
    service(250, CARD, { sold_item_id: 31129200 }),
    service(900, CARD, { sold_item_id: 20413518 }),
    tx({ amount: 1200, expense: { id: 7, title: 'Продажа товаров' }, sold_item_type: 'good', sold_item_id: 46157824 }),
    tx({ amount: 300, expense: { id: 7, title: 'Продажа товаров' }, sold_item_type: 'good', sold_item_id: 37717604 }),
  ]);
  assert.equal(row(report, 'fixed.coal').cash, 16200);
  assert.equal(row(report, 'fixed.firewood').total, 0);
  assert.equal(row(report, 'variable.brooms_purchase').cashless, 40000);
  assert.equal(row(report, 'fixed.drinks').cash, 6110);
  assert.equal(row(report, 'variable.goods_purchase').cash, 1000);
  assert.equal(row(report, 'revenue.kitchen').cashless, 1150);
  assert.equal(row(report, 'revenue.drinks').total, 0);
  assert.equal(row(report, 'revenue.goods').cash, 1200);
  assert.equal(row(report, 'revenue.additional_service').cash, 300);
});

test('a new article named like a report row lands in that row; ID rules still win', () => {
  const report = build([
    tx({ amount: -5000, account: BANK, expense: { id: 999001, title: 'Кредитная карта ООО "Компания"' } }),
    tx({ amount: -7000, account: BANK, expense: { id: 999002, title: ' кредит банк г ' } }),
    tx({ amount: -100, account: BANK, expense: { id: 999003, title: 'Что-то новое' } }),
  ]);
  assert.equal(row(report, 'credit.company_card').cashless, 5000);
  assert.equal(row(report, 'credit.bank_d_loan').cashless, 7000);
  assert.equal(report.unmapped.totals.total, -100);
  const stat = report.articles.find((article) => article.id === '999002');
  assert.equal(stat.row, 'credit.bank_d_loan');
  assert.equal(stat.status, 'auto');
});

test('same amount on the same day via cash and bank is listed for manual check, nothing is removed', () => {
  const salary = (amount) => expense(253302, amount, { expense: { id: 253302, title: 'Зп повар', type: 3 } });
  const report = build([
    expense(267519, -14319, { expense: { id: 267519, title: 'ЗАКУП продукты', type: 4 } }),
    expense(267519, -14319, { expense: { id: 267519, title: 'ЗАКУП продукты', type: 4 }, account: BANK, date: '2026-09-15T10:00:00+0400' }),
    expense(251664, -3500, { comment: '15.11' }),
    expense(251664, -3500, { comment: '16.11' }),
    salary(-3000), salary(-3000), expense(1, -3000, { account: BANK }),
  ]);
  assert.deepEqual([row(report, 'fixed.products').cash, row(report, 'fixed.products').cashless], [14319, 14319]);
  assert.equal(row(report, 'fixed.water').cash, 7000);
  assert.equal(row(report, 'fixed.cook_salary').cash, 6000);
  assert.equal(report.possibleDuplicates.length, 1);
  assert.deepEqual(
    { date: report.possibleDuplicates[0].date, amount: report.possibleDuplicates[0].amount, n: report.possibleDuplicates[0].operations.length },
    { date: '2026-09-15', amount: 14319, n: 2 },
  );
});

test('printable sheet matches the reference: labels, order, minus on expenses, totals, title', () => {
  const report = build([service(1000), service(500, CARD), expense(253305, -300), expense(267519, -200, { account: BANK })]);
  const sheet = financeSheet(report);
  assert.equal(sheet.title, 'СЕНТЯБРЬ');
  assert.equal(sheetTitle('2026-09-01', '2026-09-15'), '01.09.2026 — 15.09.2026');
  assert.equal(sheetTitle('2024-02-01', '2024-02-29'), 'ФЕВРАЛЬ');
  assert.deepEqual(sheet.rows.filter((r) => r.kind === 'block').map((r) => r.title), ['ВЫРУЧКА', 'ПОСТОЯННЫЕ РАСХОДЫ', 'ПЕРЕМЕННЫЕ РАСХОДЫ', 'КРЕДИТЫ']);
  const revenue = sheet.rows.filter((r) => r.key.startsWith('row:revenue:')).map((r) => r.title);
  assert.deepEqual(revenue, ['ББ', 'МБ', 'ББ2', 'Пармастер', 'Продление', 'Доп. Место', 'Кухня', 'Напитки', 'Пиво', 'Снеки', 'Сертификаты', 'Доп. усл.', 'Товары', 'Веники']);
  assert.deepEqual(sheet.rows.filter((r) => r.key.startsWith('row:revenue:')).slice(0, 3).map((r) => r.fill), ['#FFFFFF', '#FFFFFF', '#FFFFFF']);
  assert.equal(sheet.rows.find((r) => r.key === 'row:fixed:fixed.stoker_salary').title, 'Зп истопник');
  assert.equal(sheet.rows.find((r) => r.key === 'row:credit:credit.company_loan').title, 'Кредит ООО «Компания»');
  assert.deepEqual(sheet.rows.find((r) => r.key === 'row:fixed:fixed.stoker_salary').amounts, { cash: -300, cashless: -0, total: -300 });
  assert.deepEqual(sheet.rows.find((r) => r.key === 'block:revenue').amounts, { cash: 1000, cashless: 500, total: 1500 });
  assert.deepEqual(sheet.rows.find((r) => r.key === 'block:fixed').amounts, { cash: -300, cashless: -200, total: -500 });
  assert.deepEqual(sheet.rows.find((r) => r.key === 'total:expenses').amounts, { cash: -300, cashless: -200, total: -500 });
  const balance = sheet.rows.at(-1);
  assert.equal(balance.title, 'ДОХОД');
  assert.deepEqual(balance.amounts, { cash: 700, cashless: 300, total: 1000 });
  const compared = financeSheet(report, build([service(400, CASH, { date: '2026-08-15T06:00:00+0400' })], { from: '2026-08-01', to: '2026-08-31' }));
  assert.equal(compared.rows.find((r) => r.key === 'block:revenue').previous.total, 400);
});

test('xlsx report sheet: month in the black header, colors, ruble format, SUM formulas that reproduce the totals', () => {
  const report = build([service(1000), service(500, CARD), expense(253305, -300), expense(267519, -200, { account: BANK })]);
  const files = new Map(financeWorkbookFiles(report));
  const stylesXml = files.get('xl/styles.xml');
  for (const color of ['FF000000', 'FFE2EFDA', 'FFFFD966', 'FFF4B183', 'FFDDEBF7']) assert.ok(stylesXml.includes(`rgb="${color}"`), color);
  assert.ok(stylesXml.includes('formatCode="#,##0.00&quot; ₽&quot;"') && stylesXml.includes('<name val="Calibri"/>'));
  const xml = files.get('xl/worksheets/sheet1.xml');
  const cells = new Map([...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>(.*?)<\/c>)/g)].map(([, ref, body = '']) => [ref, body]));
  const text = (ref) => cells.get(ref)?.match(/<t[^>]*>(.*?)<\/t>/)?.[1];
  assert.deepEqual(['A1', 'B1', 'C1', 'D1'].map(text), ['СЕНТЯБРЬ', 'НАЛ', 'Б/Н', 'Всего']);
  const last = Math.max(...[...cells.keys()].map((ref) => Number(ref.slice(1))));
  assert.equal(text(`A${last}`), 'ФОРМА ОПЛАТЫ');
  const rowOf = (title) => [...cells.keys()].find((ref) => ref.startsWith('A') && text(ref) === title).slice(1);
  const formula = (ref) => cells.get(ref)?.match(/<f>(.*?)<\/f>/)?.[1];
  const value = (ref) => Number(cells.get(ref)?.match(/<v>(.*?)<\/v>/)?.[1]);
  assert.ok(xml.includes(`<mergeCell ref="A${rowOf('ВЫРУЧКА')}:D${rowOf('ВЫРУЧКА')}"/>`));
  const balance = rowOf('ДОХОД');
  const expenses = rowOf('Общие расходы');
  assert.match(formula(`D${expenses}`), /^D\d+\+D\d+\+D\d+$/);
  assert.equal(formula(`D${balance}`), `D${rowOf('1. ББ') - 0 + 14}+D${expenses}`);
  assert.equal(value(`D${balance}`), 1000);
  assert.equal(value(`D${expenses}`), -500);
  assert.equal(formula(`D${rowOf('1. ББ')}`), `B${rowOf('1. ББ')}+C${rowOf('1. ББ')}`);
  assert.equal(formula(`B${Number(rowOf('1. ББ')) + 14}`), `SUM(B${rowOf('1. ББ')}:B${Number(rowOf('1. ББ')) + 13})`);
  const evaluate = (ref, depth = 0) => {
    const f = formula(ref);
    if (!f || depth > 5) return value(ref) || 0;
    const sum = f.match(/^SUM\(([A-Z])(\d+):[A-Z](\d+)\)$/);
    if (sum) { let t = 0; for (let r = Number(sum[2]); r <= Number(sum[3]); r++) t += evaluate(`${sum[1]}${r}`, depth + 1); return t; }
    return f.split('+').reduce((t, part) => t + evaluate(part, depth + 1), 0);
  };
  assert.equal(Math.round(evaluate(`D${balance}`) * 100) / 100, 1000);
  assert.equal(Math.round(evaluate(`B${expenses}`) * 100) / 100, -300);
});

test('November account assignments keep kvass, cards and the renamed design expense in their sections', () => {
  const report = build([
    tx({ expense: { id: 7 }, sold_item_type: 'good', sold_item_id: 56402075, amount: 140 }),
    expense(362925, -100, { account: BANK }),
    expense(362950, -200, { account: BANK }),
    expense(362945, -300, { account: BANK }),
    tx({ expense: { id: 900001, title: 'Проектировка' }, amount: -400 }),
  ]);
  assert.equal(row(report, 'revenue.drinks').cash, 140);
  assert.equal(row(report, 'fixed.contractor_salary').cash, 400);
  assert.equal(report.totals.credit.cashless, 600);
  assert.equal(report.unmapped.rows.length, 0);
});

test('повторная загрузка не дублирует операцию, а в Excel нет листа сверки', () => {
  const linen = expense(251646, -27480, { account: BANK });
  const report = build([linen, linen]);
  assert.equal(report.operations.length, 1);
  assert.equal(report.totals.balance.total, -27480);
  const files = new Map(financeWorkbookFiles(report));
  assert.doesNotMatch(files.get('xl/workbook.xml'), /Сверка/);
  assert.match(files.get('xl/worksheets/sheet5.xml'), /Выручка до КПП/);
});
