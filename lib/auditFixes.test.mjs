import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildFinanceReport, resolveMapping } from './finance/engine.ts';
import { EXPENSE_COLUMNS } from './finance/detail.ts';
import { financeWorkbookFiles } from './finance/excel.ts';
import { workWindow } from './workerRecords.ts';

test('лист «Переменные расходы»: все колонки ТЗ, суммы и ID числами, дата датой, печать A4 альбомная', () => {
  const date = '2026-12-10';
  const transactions = [
    { id: 14, amount: -120, date: `${date}T14:30:00+10:00`, comment: 'краска', expense: { id: 1, title: 'Материалы' }, account: { id: 1, title: 'Касса' } },
    { id: 15, amount: 20, date: `${date}T15:10:00+10:00`, expense: { id: 1, title: 'Материалы' } },
  ];
  const report = buildFinanceReport({ from: date, to: date, transactions, records: new Map(), mapping: resolveMapping(), warnings: [] });
  assert.deepEqual(EXPENSE_COLUMNS, ['Дата и время', 'Операция', 'Статья YCLIENTS', 'ID статьи', 'Сумма, ₽', 'Оплата', 'Касса', 'Комментарий', 'Источник', 'ID операции']);
  for (const files of [new Map(financeWorkbookFiles(report, null, 'expenses')), new Map(financeWorkbookFiles(report))]) {
    const index = [...files.get('xl/workbook.xml').matchAll(/<sheet name="([^"]+)"/g)].findIndex(([, name]) => name === 'Переменные расходы');
    const xml = files.get(`xl/worksheets/sheet${index + 1}.xml`);
    const cells = new Map([...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>(.*?)<\/c>)/g)].map(([, ref, body = '']) => [ref, body]));
    const text = (ref) => cells.get(ref)?.match(/<t[^>]*>(.*?)<\/t>/)?.[1];
    const number = (ref) => cells.get(ref)?.match(/^<v>(-?[\d.]+)<\/v>$/)?.[1];
    assert.ok(text('A1'), 'период в заголовке');
    assert.deepEqual('ABCDEFGHIJ'.split('').map((c) => text(`${c}2`)), EXPENSE_COLUMNS);
    assert.match(number('A4'), /^\d+\.\d+$/, 'дата — серийное число Excel');
    assert.equal(number('E4'), '-120');
    assert.equal(number('E5'), '20');
    assert.equal(number('J4'), '14');
    assert.equal(text('C4'), 'Материалы');
    assert.equal(text('H4'), 'краска');
    assert.equal(text('A6'), 'ИТОГО');
    assert.equal(number('E6'), '-100');
    assert.ok([...cells.keys()].some((ref) => text(ref) === 'ОБЩИЙ ИТОГ'));
    assert.match(xml, /paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/);
    assert.match(files.get('xl/workbook.xml'), /_xlnm\.Print_Titles[^>]*>'Переменные расходы'!\$1:\$2</);
  }
  const styles = new Map(financeWorkbookFiles(report, null, 'expenses')).get('xl/styles.xml');
  assert.match(styles, /formatCode="\+#,##0\.00/, 'знак «+» у поступлений');
});

test('расписание бань для сотрудника берёт рабочие сутки, а не календарную дату', async () => {
  assert.equal(workWindow(Date.parse('2026-12-11T02:00:00+10:00')).workDate, '2026-12-10');
  assert.equal(workWindow(Date.parse('2026-12-11T07:00:00+10:00')).workDate, '2026-12-11');
  const route = await readFile(new URL('../app/api/worker/schedule/route.ts', import.meta.url), 'utf8');
  assert.match(route, /workWindow\(Date\.now\(\)\)/);
  assert.doesNotMatch(route, /vladivostokDate/);
});
