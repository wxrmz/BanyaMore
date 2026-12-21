'use client';

import { Fragment } from 'react';
import { detailTitle, EXPENSE_COLUMNS, INCOME_COLUMNS, netIncomeRows, type variableExpenseGroups } from '@/lib/finance/detail';
import type { FinanceReport } from '@/lib/finance/engine';
import type { DrawerTarget } from './FinanceOperationsDrawer';

const rubles = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (value: number) => `${rubles.format(value || 0)} ₽`;

export function NetIncomeTable({ report }: { report: Pick<FinanceReport, 'blocks' | 'totals' | 'from' | 'to'> }) {
  const rows = netIncomeRows(report);
  return <table className="finance-detail finance-income min-w-[780px]">
    <caption>{detailTitle(report.from, report.to)}</caption>
    <colgroup>{[19.4, 18, 26.7, 23.3, 12.6].map(width => <col key={width} style={{ width: `${width}%` }} />)}</colgroup>
    <thead><tr>{INCOME_COLUMNS.map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
    <tbody>{rows.map((row, i) => (
      <Fragment key={i}>
        <tr style={{ backgroundColor: row.fill }} className={i >= rows.length - 2 ? 'income-total' : undefined}>
          <th scope="row">{row.title}</th>
          {row.values.map((amount, index) => <td className="sheet-num" key={index}>{money(amount)}</td>)}
        </tr>
        {i === 0 && <tr><th colSpan={5} className="income-band">РАСХОДНАЯ ЧАСТЬ</th></tr>}
      </Fragment>
    ))}</tbody>
  </table>;
}

export function VariableExpensesTable({ groups, total, from, to, onOpen }: {
  groups: ReturnType<typeof variableExpenseGroups>; total: number; from: string; to: string; onOpen?: (target: DrawerTarget) => void;
}) {
  const headings = <tr>{EXPENSE_COLUMNS.map(column => <th key={column} scope="col">{column}</th>)}</tr>;
  return <table className="finance-detail finance-variable min-w-[1180px]">
    <caption>{detailTitle(from, to, true)}</caption>
    <colgroup>{[9.5, 13, 14, 5.5, 9, 8, 10, 18, 7, 6].map((width, i) => <col key={i} style={{ width: `${width}%` }} />)}</colgroup>
    <thead>{headings}</thead>
    {groups.map((group, index) => (
      <tbody key={group.key} style={{ backgroundColor: index % 2 ? '#F8CBAD' : '#F9D0A5' }}>
        <tr><th scope="rowgroup" colSpan={10}>{group.title}</th></tr>
        {group.operations.map((op, row) => (
          <tr className="expense-entry" key={`${op.id}-${row}`}>
            <td>{group.key === 'variable.statement' ? op.vladDateTime.slice(0, 10).split('-').reverse().join('.') : op.vladDateTime}</td>
            <td>{op.name}</td>
            <td>{op.articleTitle}</td>
            <td>{op.articleId}</td>
            <td className="sheet-num">{op.amount > 0 ? '+' : ''}{money(op.amount)}</td>
            <td>{op.payment === 'cash' ? 'Наличные' : 'Безналичные'}</td>
            <td>{op.accountTitle}</td>
            <td>{op.comment}</td>
            <td>{op.source}</td>
            <td>{op.id}</td>
          </tr>
        ))}
        <tr><th scope="row" colSpan={4}>ИТОГО</th><td>{onOpen ? (
          <button type="button" className="w-full hover:underline" aria-label={`${group.title}, операции, ${money(group.total)}`}
            onClick={() => onOpen({ cell: `row:${group.key}`, payment: 'all', title: group.title })}>{money(group.total)}</button>
        ) : money(group.total)}</td><td colSpan={5} /></tr>
      </tbody>
    ))}
    <tfoot><tr><th scope="row" colSpan={4}>ОБЩИЙ ИТОГ</th><td>{money(total)}</td><td colSpan={5} /></tr>{headings}</tfoot>
  </table>;
}
