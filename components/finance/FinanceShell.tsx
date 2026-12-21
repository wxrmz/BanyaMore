'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import AdminNav from '@/components/admin/AdminNav';
import { vladivostokDate } from '@/lib/vladivostokTime';

const ALLOWED_ROLES = new Set(['owner', 'director']);
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

export const inputClass = 'h-11 rounded-lg border border-[#d6a15f]/35 bg-[#0f0c09] px-3 text-base font-semibold text-[#f4eee4] outline-none transition focus:border-[#d6a15f]';
export const buttonClass = 'inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#d6a15f]/40 px-4 text-sm font-extrabold uppercase tracking-[0.08em] text-[#f4eee4] transition hover:border-[#d6a15f] hover:bg-[#d6a15f]/10 disabled:cursor-not-allowed disabled:opacity-40';
export const primaryButtonClass = 'inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#d6a15f] bg-[#d6a15f] px-4 text-sm font-extrabold uppercase tracking-[0.08em] text-[#15110d] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40';

const moneyFormat = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const formatMoney = (value: number) => moneyFormat.format(Math.abs(value) < 0.005 ? 0 : value);

const pad = (value: number) => String(value).padStart(2, '0');
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const monthPeriod = (year: number, month: number) => ({ from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(lastDay(year, month))}` });
const addDays = (value: string, days: number) => {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
export const isWholeMonth = (from: string, to: string) => from.endsWith('-01') && from.slice(0, 7) === to.slice(0, 7) && addDays(to, 1).endsWith('-01');

export type Period = { from: string; to: string };

export function useFinancePeriod() {
  const [period, setPeriodState] = useState<Period | null>(null);
  useEffect(() => {
    const search = new URLSearchParams(window.location.search);
    const from = search.get('from') ?? '';
    const to = search.get('to') ?? '';
    if (isoDate.test(from) && isoDate.test(to) && from <= to) setPeriodState({ from, to });
    else {
      const [year, month] = vladivostokDate().split('-').map(Number);
      setPeriodState(monthPeriod(year, month));
    }
  }, []);
  const setPeriod = useCallback((next: Period) => {
    setPeriodState(next);
    const url = new URL(window.location.href);
    url.searchParams.set('from', next.from);
    url.searchParams.set('to', next.to);
    window.history.replaceState(null, '', url);
  }, []);
  return [period, setPeriod] as const;
}

export function FinancePeriodPicker({ period, onChange }: { period: Period; onChange: (period: Period) => void }) {
  const [custom, setCustom] = useState(!isWholeMonth(period.from, period.to));
  const [draft, setDraft] = useState(period);
  useEffect(() => setDraft(period), [period]);
  const [year, month] = period.from.split('-').map(Number);
  const currentYear = Number(vladivostokDate().slice(0, 4));
  const years = Array.from({ length: currentYear - 2024 + 2 }, (_, index) => 2024 + index);

  const shift = (direction: -1 | 1) => {
    if (isWholeMonth(period.from, period.to)) {
      const next = new Date(Date.UTC(year, month - 1 + direction, 1));
      onChange(monthPeriod(next.getUTCFullYear(), next.getUTCMonth() + 1));
      return;
    }
    const days = Math.round((Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000) + 1;
    onChange({ from: addDays(period.from, direction * days), to: addDays(period.to, direction * days) });
  };

  return (
    <div className="flex flex-wrap items-end gap-2">
      <button type="button" onClick={() => shift(-1)} className={buttonClass} aria-label="Предыдущий период">←</button>
      {custom ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (isoDate.test(draft.from) && isoDate.test(draft.to) && draft.from <= draft.to) onChange(draft);
          }}
        >
          <label className="flex flex-col gap-1 text-xs font-bold uppercase tracking-[0.08em] text-[#81776d]">
            С
            <input type="date" value={draft.from} max={draft.to} onChange={(event) => setDraft({ ...draft, from: event.target.value })} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-bold uppercase tracking-[0.08em] text-[#81776d]">
            По
            <input type="date" value={draft.to} min={draft.from} onChange={(event) => setDraft({ ...draft, to: event.target.value })} className={inputClass} />
          </label>
          <button type="submit" className={buttonClass}>Показать</button>
        </form>
      ) : (
        <>
          <select aria-label="Месяц" value={month} onChange={(event) => onChange(monthPeriod(year, Number(event.target.value)))} className={inputClass}>
            {MONTHS.map((title, index) => <option key={title} value={index + 1}>{title}</option>)}
          </select>
          <select aria-label="Год" value={year} onChange={(event) => onChange(monthPeriod(Number(event.target.value), month))} className={inputClass}>
            {(years.includes(year) ? years : [...years, year].sort()).map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </>
      )}
      <button type="button" onClick={() => shift(1)} className={buttonClass} aria-label="Следующий период">→</button>
      <button
        type="button"
        onClick={() => {
          if (custom) onChange(monthPeriod(year, month));
          setCustom(!custom);
        }}
        className={buttonClass}
      >
        {custom ? 'По месяцам' : 'Свой период'}
      </button>
    </div>
  );
}

export default function FinanceShell({ title, children }: { title: string; children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'allowed' | 'denied'>('checking');
  useEffect(() => {
    let ignore = false;
    fetch('/api/admin/session', { cache: 'no-store' })
      .then((response) => response.json() as Promise<{ authenticated?: boolean; role?: string }>)
      .then((payload) => { if (!ignore) setState(payload.authenticated && payload.role && ALLOWED_ROLES.has(payload.role) ? 'allowed' : 'denied'); })
      .catch(() => { if (!ignore) setState('denied'); });
    return () => { ignore = true; };
  }, []);

  return (
    <main className="admin-page min-h-screen bg-[#080706] px-4 py-8 text-[#f4eee4] sm:px-6 lg:px-10">
      <div className="mx-auto w-full max-w-[1500px]">
        <AdminNav />
        <h1 className="mb-6 text-2xl font-extrabold text-[#f4eee4] sm:text-3xl">{title}</h1>
        {state === 'checking' && <p className="text-lg font-semibold text-[#81776d]">Проверка доступа…</p>}
        {state === 'denied' && (
          <div className="rounded-lg border border-[#d6a15f]/35 bg-[#15110d] px-5 py-4 text-base font-semibold leading-7 text-[#b9aea0]">
            Раздел доступен только владельцу и директору.{' '}
            <Link href="/admin/calendar-note" className="font-extrabold text-[#d6a15f] underline">Перейти к отчётам и входу</Link>
          </div>
        )}
        {state === 'allowed' && children}
      </div>
    </main>
  );
}
