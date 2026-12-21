'use client';

import { useEffect, useState } from 'react';
import Journal, { JournalDate, type CustomerTarget } from './yclients/Journal';
import { ClientsPanel, ExpensesPanel, Templates } from './yclients/WorkbenchPanels';
import { buttonClass, formatMoney } from '@/components/finance/FinanceShell';
import StockReceipt from './yclients/StockReceipt';
import DailyReportImages from './DailyReportImages';
import WorkerReminder from './WorkerReminder';
import StaffPushSettings from './StaffPushSettings';
import { copyText, mutateWorkbench, panel, useWorkbench, type BathChoice, type Mutation } from './yclients/shared';
import { getAdminReportDeadlineDelays, shiftIsoDate } from '@/lib/adminDateRange';
import { vladivostokDate } from '@/lib/vladivostokTime';
import type { AdminDashboard } from '@/lib/dashboardTypes';

type WorkTab = 'journal' | 'expenses' | 'stock' | 'customers';
const CHAT = 'https://wahelp.ru/app/messenger/';
const tabs: [WorkTab, string][] = [
  ['journal', 'Журнал записи'], ['expenses', 'Ввод расходов'], ['stock', 'Товары и расходники'], ['customers', 'Клиентская база'],
];

function WindowPanel({ kind, date, changeDate, min, update }: {
  kind: 'free' | 'busy'; date: string; changeDate: (value: string) => void; min?: string; update: number;
}) {
  const [refresh, setRefresh] = useState(0);
  const [message, setMessage] = useState('');
  const status = useWorkbench<string>({ view: kind, date }, refresh + update);
  const result = 'data' in status ? status.data : undefined;
  useEffect(() => setMessage(''), [date]);
  return <section className={`${panel} grid gap-2`}>
    <h2 className="font-extrabold">{kind === 'free' ? 'Свободные окна по баням' : 'Все занятые времена'}</h2>
    <JournalDate date={date} label={kind === 'free' ? 'Дата свободных окон' : 'Дата занятых времён'} min={min} setDate={changeDate} />
    <div className="flex flex-wrap gap-2">
      <button className={buttonClass} onClick={() => { setRefresh((counter) => counter + 1); setMessage(''); }}>Обновить</button>
      <button className={buttonClass} disabled={!result} onClick={() => result && void copyText(result).then((copied) => setMessage(copied ? (kind === 'free' ? 'Окна скопированы.' : 'Времена скопированы.') : 'Выделите текст и скопируйте вручную.'))}>{kind === 'free' ? 'Копировать окна' : 'Копировать времена'}</button>
    </div>
    {result && <p className="whitespace-pre-line text-sm">{result}</p>}
    {'loading' in status && status.loading && <p role="status">{kind === 'free' ? 'Загрузка окон…' : 'Загрузка времён…'}</p>}
    {'error' in status && <p role="alert">{status.error}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}

function DailyTotals({ date, update }: { date: string; update: number }) {
  type Response = AdminDashboard & { reportAccess?: { closesAt?: string; serverNow?: string }; message?: string };
  const [value, setValue] = useState<{ date: string; revision: number; report: Response; deadline?: number }>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    const current = performance.now();
    setError('');
    fetch(`/api/admin/yclients?date=${encodeURIComponent(date)}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const report = await response.json() as Response;
        if (!response.ok) throw new Error(report.message || 'Итоги дня недоступны.');
        if (controller.signal.aborted) return;
        const access = report.reportAccess;
        const delays = access?.closesAt && access.serverNow
          ? getAdminReportDeadlineDelays(access.closesAt, access.serverNow, performance.now() - current) : null;
        if (delays?.maskAfterMs === 0) throw new Error('Доступ к этой дате закрыт.');
        const deadline = delays ? performance.now() + delays.maskAfterMs : undefined;
        setValue({ date, revision: update, report, deadline });
        if (delays) timer = window.setTimeout(() => { setValue(undefined); setError('Доступ к этой дате закрыт.'); }, delays.maskAfterMs);
      }).catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [date, update]);
  const current = value?.date === date && value.revision === update ? value : undefined;
  const report = current?.report.report;
  const warning = current?.report.dataHealth?.issues.find((issue) => issue.id === 'loyalty:kpp')?.message;
  return <section className={panel}>
    <h2 className="mb-2 font-extrabold">Итоги дня</h2>
    {error ? <p role="alert">{error}</p> : !current ? <p role="status">Загрузка итогов…</p> : !report ? <p>YCLIENTS не вернул финансовые данные.</p> : <>
      <dl className="grid grid-cols-[1fr_auto] gap-1 text-sm">
        {([['Приход', report.income], ['Расход', report.expense], ['Предоплаты', report.prepayments], ['Безналичная оплата', report.cashless], ['Сдал', report.surrendered]] as const)
          .map(([title, amount]) => <div className="contents" key={title}><dt>{title}</dt><dd>{formatMoney(amount)} ₽</dd></div>)}
      </dl>
      {warning && <p role="status" className="mt-2 text-sm text-[#f0b45e]">{warning}</p>}
      <DailyReportImages key={date} report={report} deadline={current.deadline} />
    </>}
  </section>;
}

export default function YclientsWorkbench({ today, limited, baths }: { today: string; limited: boolean; baths: BathChoice[] }) {
  const [selected, setSelected] = useState<WorkTab>('journal');
  const [chatKey, setChatKey] = useState(0);
  const [target, setTarget] = useState<CustomerTarget | null>(null);
  const [update, setUpdate] = useState(0);
  const [freeDate, setFreeDate] = useState(today);
  const [busyDate, setBusyDate] = useState(today);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [currentDay, setCurrentDay] = useState(today);
  const min = limited ? shiftIsoDate(currentDay, -1) : undefined;
  useEffect(() => {
    const refresh = () => {
      const actual = vladivostokDate();
      if (actual !== currentDay) { setCurrentDay(actual); setUpdate((value) => value + 1); }
    };
    const timer = window.setInterval(refresh, 10_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [currentDay]);

  const mutate: Mutation = async (body) => {
    setMessage('');
    setFailed(false);
    try {
      const result = await mutateWorkbench<{ message?: string } | null>(body);
      setMessage(typeof result?.message === 'string' ? result.message
        : body.action === 'kitchenComment' ? 'Комментарий для кухни сохранён.' : 'Изменение подтверждено YCLIENTS.');
      setUpdate((value) => value + 1);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Не удалось завершить действие.');
      setFailed(true);
      throw cause;
    }
  };
  return <div className="yc-workbench grid min-w-0 gap-5 min-[980px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
    <section className="min-w-0">
      <nav aria-label="Рабочие разделы YCLIENTS" className="mb-4 flex flex-wrap gap-2">
        {tabs.map(([id, title]) => <button key={id} className={`${buttonClass} ${selected === id ? 'bg-[#6b4c29]' : ''}`} aria-pressed={selected === id}
          onClick={() => { setSelected(id); if (id === 'customers') setTarget(null); setMessage(''); }}>{title}</button>)}
      </nav>
      {message && <p role={failed ? 'alert' : 'status'} className="sticky top-0 z-10 mb-3 rounded bg-[#2a1d12] p-2">{message}</p>}
      {selected === 'journal' && <Journal min={min} today={currentDay} update={update} baths={baths} mutate={mutate}
        openClient={(client) => { setSelected('customers'); setTarget(client); }} />}
      {selected === 'expenses' && <ExpensesPanel today={currentDay} update={update} mutate={mutate} />}
      {selected === 'stock' && <StockReceipt today={currentDay} update={update} mutate={mutate} />}
      {selected === 'customers' && <ClientsPanel key={target?.id || target?.phone || 'search'} target={target} update={update} mutate={mutate} />}
    </section>
    <aside className="grid min-w-0 content-start gap-3">
      <section className={panel}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-extrabold">Чат WAHelp</h2><button type="button" className={buttonClass} onClick={() => setChatKey((value) => value + 1)}>Обновить чат</button><a href={CHAT} target="_blank" rel="noreferrer" className={buttonClass}>В отдельной вкладке</a>
        </div>
        <iframe key={chatKey} className="h-[clamp(560px,calc(100vh-10rem),900px)] w-full rounded bg-[#0f0c09]" src={CHAT} title="Чат WAHelp" loading="lazy" referrerPolicy="no-referrer" />
      </section>
      <Templates />
      <WindowPanel kind="free" date={freeDate} changeDate={setFreeDate} min={min} update={update} />
      <WindowPanel kind="busy" date={busyDate} changeDate={setBusyDate} min={min} update={update} />
      <DailyTotals date={busyDate} update={update} />
      <StaffPushSettings />
      <WorkerReminder />
    </aside>
  </div>;
}
