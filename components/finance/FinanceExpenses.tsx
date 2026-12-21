'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { VariableExpensesTable } from './FinanceDetailTables';
import FinanceOperationsDrawer, { type DrawerTarget } from './FinanceOperationsDrawer';
import { buttonClass, FinancePeriodPicker, useFinancePeriod } from './FinanceShell';
import type { FinanceReport } from '@/lib/finance/engine';
import type { variableExpenseGroups } from '@/lib/finance/detail';
import { readApiJson } from '@/lib/readApiJson';

type Data = { report: Pick<FinanceReport, 'from' | 'to' | 'totals' | 'warnings'>; expenses: ReturnType<typeof variableExpenseGroups> };

export default function FinanceExpenses() {
  const [period, setPeriod] = useFinancePeriod();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  const closeDrawer = useCallback(() => setDrawer(null), []);
  const query = period ? new URLSearchParams({ ...period, view: 'expenses' }).toString() : '';
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    setData(null);
    setError('');
    fetch(`/api/admin/finance/report?${query}`, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        const payload = await readApiJson<any>(response);
        if (!response.ok) throw new Error(payload.message || 'Не удалось загрузить расходы.');
        if (!controller.signal.aborted) setData(payload);
      })
      .catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [query]);

  if (!period) return null;
  const current = data?.report.from === period.from && data.report.to === period.to ? data : null;
  return <>
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <Link className={buttonClass} href={`/admin/finance?${new URLSearchParams(period)}`}>Сводный отчёт</Link>
      <FinancePeriodPicker period={period} onChange={setPeriod} />
      <a className={buttonClass} href={`/api/admin/finance/export?${query}`}>Выгрузить в Excel</a>
      <button className={buttonClass} disabled={!current} onClick={() => window.print()}>Печать</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!current && !error && <p role="status">Загрузка расходов…</p>}
    {current && <>
      {!current.expenses.length && <p className="mb-3">В выбранном периоде нет переменных расходов.</p>}
      <div className="overflow-x-auto">
        <VariableExpensesTable groups={current.expenses} total={-current.report.totals.variable.total} {...period} onOpen={setDrawer} />
      </div>
      <div className="finance-print finance-print-detail">
        <VariableExpensesTable groups={current.expenses} total={-current.report.totals.variable.total} {...period} />
      </div>
    </>}
    {drawer && <FinanceOperationsDrawer period={period} target={drawer} onClose={closeDrawer} />}
  </>;
}
