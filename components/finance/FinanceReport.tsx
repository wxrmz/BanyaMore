'use client';

import Link from 'next/link';
import { NetIncomeTable } from './FinanceDetailTables';
import { useCallback, useEffect, useState } from 'react';
import FinancePrintSheet from '@/components/finance/FinancePrintSheet';
import FinanceOperationsDrawer, { type DrawerTarget } from '@/components/finance/FinanceOperationsDrawer';
import { buttonClass, FinancePeriodPicker, formatMoney, primaryButtonClass, useFinancePeriod } from '@/components/finance/FinanceShell';
import type { FinanceReport as Report } from '@/lib/finance/engine';
import { readApiJson } from '@/lib/readApiJson';

type Summary = Pick<Report, 'from' | 'to' | 'blocks' | 'unmapped' | 'totals' | 'excluded' | 'possibleDuplicates' | 'warnings' | 'bathRevenue'>;
type Payload = { ok: boolean; message?: string; report?: Summary; previous?: Summary | null; fetchedAt?: string; lastSuccessAt?: string | null };

const AUTO_REFRESH_MS = 5 * 60_000;
const dateTime = (value?: string | null) => value
  ? new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Vladivostok', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
  : '—';

function BathRevenue({ rows }: { rows: Report['bathRevenue'] }) {
  const discount = rows.reduce((sum, row) => sum + row.kpp, 0);
  return <details className="mb-4 rounded-lg border border-[#d6a15f]/40 p-3">
    <summary className="cursor-pointer font-bold">
      Выручка бань до скидок КПП · в выручку включено {formatMoney(discount)} ₽ скидок
    </summary>
    <div className="mt-2 overflow-x-auto">
      <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
        <thead><tr>{['Баня', 'Оплаты по аренде', 'Скидки КПП', 'Выручка до КПП'].map(title =>
          <th key={title} className="p-2 first:text-left">{title}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.key} className="border-t border-[#d6a15f]/20">
          <th className="p-2 text-left">{row.title}</th>
          {[row.paid, row.kpp, row.gross].map((v, i) => <td className="p-2" key={i}>{formatMoney(v)} ₽</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="mt-2 text-sm">Скидки уже включены в выручку и учтены в расходах «Чеки за КПП». Отдельные компенсации входят только в расходы.</p>
  </details>;
}

export default function FinanceReport() {
  const [period, setPeriod] = useFinancePeriod();
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [compare, setCompare] = useState(false);
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);

  const load = useCallback(async (force = false) => {
    if (!period) return;
    setLoading(true);
    try {
      const query = new URLSearchParams({ ...period, compare: compare ? '1' : '0' });
      const response = await fetch(`/api/admin/finance/report?${query}`, { method: force ? 'POST' : 'GET', cache: 'no-store' });
      const payload = await readApiJson<Payload>(response);
      if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось загрузить отчёт.');
      setData(payload);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить отчёт.');
    } finally {
      setLoading(false);
    }
  }, [period, compare]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), AUTO_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const report = data?.report && period && data.report.from === period.from && data.report.to === period.to ? data.report : null;
  const previous = compare ? data?.previous ?? null : null;
  const closeDrawer = useCallback(() => setDrawer(null), []);
  if (!period) return null;

  return (
    <section>
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <FinancePeriodPicker period={period} onChange={setPeriod} />
        <Link href={`/admin/finance/expenses?${new URLSearchParams(period)}`} className={buttonClass}>Переменные расходы</Link>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-[#d6a15f]/25 px-3 text-sm font-bold text-[#b9aea0]">
            <input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)} className="h-5 w-5 accent-[#d6a15f]" />
            Сравнить с прошлым периодом
          </label>
          <button type="button" onClick={() => void load(true)} disabled={loading} className={primaryButtonClass}>
            {loading ? 'Загрузка…' : 'Синхронизировать'}
          </button>
          <a href={`/api/admin/finance/export?${new URLSearchParams({ ...period, compare: compare ? '1' : '0' })}`} className={buttonClass}>Excel</a>
          <button type="button" onClick={() => window.print()} disabled={!report} className={buttonClass}>Печать</button>
        </div>
      </div>
      <p className="mb-4 text-sm font-semibold text-[#81776d]">
        Период {period.from} — {period.to} (Владивосток) · данные YCLIENTS от {dateTime(data?.fetchedAt)} · последняя успешная синхронизация {dateTime(data?.lastSuccessAt)} · автообновление каждые 5 минут
        {previous && ` · сравнение с ${previous.from} — ${previous.to}`}
      </p>
      {report?.warnings.map((warning) => <p role="status" className="mb-3 text-[#f0b45e]" key={warning}>{warning}</p>)}
      {error && <p className="mb-4 rounded-lg border border-[#f0b45e]/40 bg-[#2a1d0d] px-4 py-3 text-base font-semibold text-[#f0b45e]">{error}</p>}
      {!report && !error && <p className="text-lg font-semibold text-[#81776d]">Загрузка отчёта…</p>}
      {report && (
        <>
          {report.bathRevenue && <BathRevenue rows={report.bathRevenue} />}
          <FinancePrintSheet report={report} previous={previous} onOpen={setDrawer} />
          {report.unmapped.rows.length > 0 && (
            <Link className="underline" href={`/admin/finance/mapping?from=${period.from}&to=${period.to}`}>Распределить операции</Link>
          )}
          <p className="mt-3 text-sm font-semibold leading-6 text-[#81776d]">
            Общие расходы включают постоянные, переменные и кредитные платежи. Доход = выручка + общие расходы{report.unmapped.rows.length > 0 ? ' + сальдо нераспределённых' : ''}.
            Нажмите на сумму, чтобы увидеть операции. Исключено: внутренние переводы — {report.excluded.transfers}, дубли — {report.excluded.duplicates}, вне периода — {report.excluded.outOfPeriod}.
          </p>
          {report.possibleDuplicates?.length > 0 && (
            <div className="mt-6 rounded-xl border border-[#f0b45e]/40 bg-[#2a1d0d] p-4">
              <h3 className="text-base font-extrabold text-[#f0b45e]">Возможные повторы — проверьте в YCLIENTS ({report.possibleDuplicates.length})</h3>
              <p className="mt-1 text-sm font-semibold text-[#b9aea0]">
                Одна сумма в один день проведена и через наличную кассу, и через банк. Возможно, покупку внесли дважды. В отчёте учтены обе операции: если это повтор, удалите лишнюю в YCLIENTS и нажмите «Синхронизировать».
              </p>
              <ul className="mt-3 grid gap-3">
                {report.possibleDuplicates.map((group) => (
                  <li key={`${group.date}:${group.amount}:${group.operations[0]?.id}`} className="rounded-lg bg-[#1a130b] px-3 py-2">
                    <p className="font-bold text-[#f4eee4]">{group.date.split('-').reverse().join('.')} · {formatMoney(group.amount)} ₽</p>
                    <ul className="mt-1 grid gap-0.5 text-sm text-[#d8cfc2]">
                      {group.operations.map((op) => (
                        <li key={op.id}>
                          {op.articleTitle} · {op.accountTitle}{op.comment ? ` · «${op.comment}»` : ''} · <span className="text-[#81776d]">операция #{op.id}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {report && <>
        <section className="mt-6">
          <div className="mb-3 flex flex-wrap gap-2">
            <button type="button" className={buttonClass} onClick={() => {
              document.body.dataset.financePrint = 'income';
              window.addEventListener('afterprint', () => { delete document.body.dataset.financePrint; }, { once: true });
              window.print();
            }}>Печать чистого дохода</button>
            <a className={buttonClass} href={`/api/admin/finance/export?${new URLSearchParams({ ...period, view: 'income' })}`}>Выгрузить чистый доход в Excel</a>
          </div>
          <div className="overflow-x-auto"><NetIncomeTable report={report} /></div>
        </section>
        <div className="finance-print finance-print-detail finance-print-income"><NetIncomeTable report={report} />{report.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div>
        <FinancePrintSheet report={report} previous={previous} />
      </>}
      {drawer && <FinanceOperationsDrawer period={period} target={drawer} onClose={closeDrawer} />}
    </section>
  );
}
