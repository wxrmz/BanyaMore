'use client';

import type { DrawerTarget } from './FinanceOperationsDrawer';
import { financeSheet, numberedTitle, SHEET_COLUMNS, SHEET_FOOTER, type SheetSource } from '@/lib/finance/sheet';

const rub = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (value: number) => `${rub.format(Math.abs(value) < 0.005 ? 0 : value)} ₽`;
const WIDTHS = [188, 175, 258, 225];
const COMPARE_WIDTHS = [36, 16, 19, 17, 17, 16];

export default function FinancePrintSheet({ report, previous, onOpen }: { onOpen?: (target: DrawerTarget) => void; report: SheetSource; previous?: SheetSource | null }) {
  const sheet = financeSheet(report, previous);
  const columns = [...SHEET_COLUMNS, ...(previous ? ['Всего (пред.)', 'Разница'] : [])];
  const widths = previous ? COMPARE_WIDTHS : WIDTHS;
  const sum = widths.reduce((a, b) => a + b, 0);
  const edge = (title: string, month: boolean) => (
    <tr className="sheet-edge">
      <th className={month ? 'sheet-month' : undefined}>{title}</th>
      {columns.map((name) => <th key={name}>{name}</th>)}
    </tr>
  );
  return (
    <div className={onOpen ? 'overflow-x-auto' : 'finance-print'} aria-hidden={!onOpen}>
      <table className={onOpen ? 'finance-detail finance-summary' : undefined}>
        <colgroup>{widths.map((width, index) => <col key={index} style={{ width: `${(width / sum) * 100}%` }} />)}</colgroup>
        <thead>{edge(sheet.title, true)}</thead>
        <tbody>
          {sheet.rows.map((row) => {
            if (!row.amounts) {
              return (
                <tr key={row.key} className={row.large ? 'sheet-block sheet-large' : 'sheet-block'} style={{ background: row.fill }}>
                  <td colSpan={columns.length + 1}>{row.title}</td>
                </tr>
              );
            }
            const cell = row.key === 'block:unmapped' ? 'unmapped' : row.key.replace(/^row:[^:]+:/, row.block === 'unmapped' ? '' : 'row:');
            const heading = row.kind === 'total' ? `Итого · ${[...report.blocks, report.unmapped].find(block => block.id === row.block)?.title}` : row.title;
            const payments = ['cash', 'cashless', 'all'] as const;
            const values = [row.amounts.cash, row.amounts.cashless, row.amounts.total];
            if (row.previous) values.push(row.previous.total, row.amounts.total - row.previous.total);
            return (
              <tr key={row.key} className={`sheet-${row.kind}`} style={{ background: row.fill }}>
                <td>{numberedTitle(row)}</td>
                {values.map((value, index) => (
                  <td key={index} className="sheet-num">
                    {onOpen && index < payments.length ? (
                      <button type="button" className="w-full text-right hover:underline"
                        aria-label={`${heading}, ${columns[index]}, ${money(value)}`}
                        onClick={() => onOpen({ cell, payment: payments[index], title: heading })}>
                        {money(value)}
                      </button>
                    ) : money(value)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        <tfoot>{edge(SHEET_FOOTER, false)}</tfoot>
      </table>
    </div>
  );
}
