import assert from 'node:assert/strict';
import test from 'node:test';
import { REPORT_IMAGE_SPECS, reportImageLayout } from './reportImageLayout.ts';

const measure = (text) => text.length * 9;

const finance = [
  { label: 'Приход', amount: '51 550 ₽' },
  { label: 'Расход', amount: '27 000 ₽' },
  { label: 'Предоплаты', amount: '10 500 ₽' },
  { label: 'Безнал', amount: '0 ₽ (0 ₽)' },
  { label: 'Сдал', amount: '14 050 ₽' },
];
const expenses = [
  { label: 'Чеки КПП', amount: '2 400 ₽' },
  { label: 'Вода', amount: '7 000 ₽', comment: 'Вода 13.12 и 14.12' },
  { label: 'Зарплата персонала', amount: '3 600 ₽' },
  { label: 'Зп истопник', amount: '3 000 ₽' },
  { label: 'Зп повар', amount: '3 000 ₽' },
  { label: 'Зп уборщица', amount: '6 000 ₽' },
  { label: 'Персонал', amount: '1 500 ₽' },
  { label: 'Такси', amount: '500 ₽' },
  { label: 'Всего расходов', amount: '27 000 ₽' },
];
const checks = [
  { label: '200 ₽ × 1', amount: '200 ₽' },
  { label: '400 ₽ × 2', amount: '800 ₽' },
  { label: '600 ₽ × 1', amount: '600 ₽' },
  { label: '800 ₽ × 1', amount: '800 ₽' },
  { label: 'Всего', amount: '2 400 ₽' },
];
const size = (layout) => [layout.width, layout.height];
const step = (kind) => REPORT_IMAGE_SPECS[kind].rowPad + REPORT_IMAGE_SPECS[kind].line;

test('mockup content gives the mockup sizes', () => {
  assert.deepEqual(size(reportImageLayout('finance', finance, measure)), [446, 844]);
  assert.deepEqual(size(reportImageLayout('expenses', expenses, measure)), [452, 639]);
  assert.deepEqual(size(reportImageLayout('checks', checks, measure)), [453, 336]);
});

test('finance stays 446×844 even with a very long cashless value', () => {
  const wide = finance.map((row) => row.label === 'Безнал' ? { ...row, amount: '1 234 567 ₽ (1 234 567 ₽)' } : row);
  assert.deepEqual(size(reportImageLayout('finance', wide, measure)), [446, 844]);
});

test('one more expense adds exactly one row step, width unchanged', () => {
  const layout = reportImageLayout('expenses', [{ label: 'Уголь', amount: '900 ₽' }, ...expenses], measure);
  assert.deepEqual(size(layout), [452, 639 + step('expenses')]);
});

test('one check less removes exactly one row step, width unchanged', () => {
  const layout = reportImageLayout('checks', checks.slice(1), measure);
  assert.deepEqual(size(layout), [453, 336 - step('checks')]);
});

test('an expense title wrapping to 3 lines adds 2 text lines, total stays in frame', () => {
  const long = 'аааааааааа '.repeat(8).trim();
  const rows = expenses.map((row, index) => index === 2 ? { ...row, label: long } : row);
  const layout = reportImageLayout('expenses', rows, measure);
  assert.equal(layout.rows[2].lines.length, 3);
  assert.deepEqual(size(layout), [452, 639 + 2 * REPORT_IMAGE_SPECS.expenses.line]);
  const total = layout.rows.at(-1);
  assert.deepEqual(total.lines, ['Всего расходов']);
  assert.ok(total.y + total.height <= layout.height);
  for (const row of layout.rows) {
    for (const line of row.lines) assert.ok(measure(line) <= REPORT_IMAGE_SPECS.expenses.textRight - REPORT_IMAGE_SPECS.expenses.textX);
  }
});
