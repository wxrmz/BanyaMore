'use client';

import { useCallback, useEffect, useState } from 'react';
import CleaningBoard from '@/components/admin/CleaningBoard';
import type { AdminRole, WorkerPermissions } from '@/lib/adminRoles';
import WorkerHistory, { WorkEventList } from '@/components/admin/WorkerHistory';
import StaffPushSettings from '@/components/admin/StaffPushSettings';
import TeamChat from '@/components/team/TeamChat';
import TeamTasks from '@/components/team/TeamTasks';
import {
  CookActions, DispatchOrderCard, FeedOrderCard, latestPerRecord, nextDay, recordIdOf, SEGMENT_ROW, segmentButton, useKitchenList, vladToday,
  type DispatchDto, type FeedOrder,
} from '@/components/kitchen/KitchenOrderCard';

type Session = { authenticated?: boolean; role?: AdminRole; name?: string; login?: string; permissions?: WorkerPermissions };
type Tab = 'cleaning' | 'kitchen' | 'schedule' | 'chat' | 'tasks';

const REFRESH_MS = 20_000;
const pillButton = (active: boolean) =>
  `inline-flex min-h-[52px] flex-1 items-center justify-center rounded-lg border px-4 text-base font-extrabold uppercase tracking-[0.08em] transition ${
    active ? 'border-[#d6a15f] bg-[#d6a15f] text-[#15110d]' : 'border-[#d6a15f]/40 bg-[#15110d] text-[#f4eee4]'
  }`;

function UpcomingOrders({ initialDate, focusOrder }: { initialDate: string; focusOrder?: number }) {
  const [date, setDate] = useState(initialDate);
  const { orders, setOrders, error } = useKitchenList<DispatchDto>(`/api/worker/kitchen?view=upcoming&date=${date}`);
  useEffect(() => { if (focusOrder) document.getElementById(`order-${focusOrder}`)?.scrollIntoView({ block: 'center' }); }, [focusOrder, orders]);
  return <div className="grid gap-4">
    <label className="grid gap-1 text-base font-bold">Дата заказов
      <input type="date" className="min-h-[48px] rounded-lg border border-[#d6a15f]/40 bg-[#15110d] px-3 text-lg" value={date} min={nextDay(vladToday())}
        onChange={(event) => { if (event.target.value) setDate(event.target.value); }} />
    </label>
    {error ? <p role="alert" className="text-base font-semibold text-[#f0b45e]">{error}</p> : null}
    {orders === null && !error ? <p className="text-lg font-bold text-[#b9aea0]">Загрузка…</p> : null}
    {orders?.length === 0 ? <p className="text-lg font-bold text-[#b9aea0]">На эту дату заказов нет.</p> : null}
    {orders?.length ? <ul className="grid gap-4">{orders.map((order) => (
      <DispatchOrderCard key={order.id} order={order} highlight={focusOrder === order.id}>
        <CookActions dispatch={order} onChanged={(changed) => changed && setOrders((list) => list?.map((item) => item.id === changed.id ? changed : item) ?? null)} />
      </DispatchOrderCard>))}</ul> : null}
  </div>;
}

function KitchenFeed({ focusId, canRemind, focusOrder }: { focusId?: string; canRemind: boolean; focusOrder?: { id: number; date: string } }) {
  const [day, setDay] = useState<'today' | 'yesterday' | 'upcoming'>(focusOrder && focusOrder.date > vladToday() ? 'upcoming' : 'today');
  const [version, setVersion] = useState(0);
  const { orders, error, failing, reload } = useKitchenList<FeedOrder>(day === 'upcoming' ? null : `/api/worker/kitchen?day=${day}`);

  useEffect(() => {
    const target = focusOrder ? document.getElementById(`order-${focusOrder.id}`) : focusId ? document.getElementById(`task-${focusId}`) : null;
    target?.scrollIntoView({ block: 'center' });
  }, [focusId, focusOrder, orders]);
  const current = latestPerRecord(orders ?? [], focusId);
  const isLatest = (order: FeedOrder) => (orders ?? []).find((candidate) => recordIdOf(candidate) === recordIdOf(order))?.id === order.id;
  const changed = () => { setVersion((value) => value + 1); void reload(); };
  return (
    <div className="grid gap-4">
      <div className={SEGMENT_ROW} role="group" aria-label="Заказы">
        <button type="button" aria-pressed={day === 'today'} className={segmentButton(day === 'today')} onClick={() => setDay('today')}>Сегодня</button>
        <button type="button" aria-pressed={day === 'yesterday'} className={segmentButton(day === 'yesterday')} onClick={() => setDay('yesterday')}>Вчера</button>
        <button type="button" aria-pressed={day === 'upcoming'} className={segmentButton(day === 'upcoming')} onClick={() => setDay('upcoming')}>Предстоящие заказы</button>
      </div>
      {day === 'upcoming' ? <UpcomingOrders initialDate={focusOrder && focusOrder.date > vladToday() ? focusOrder.date : nextDay(vladToday())} focusOrder={focusOrder?.id} /> : <>
      {error ? <p className="text-base font-semibold text-[#f0b45e]">{error}</p> : null}
      {failing ? <p className="text-base font-semibold text-[#f0b45e]">Нет связи с YCLIENTS — новые заказы могут прийти с задержкой.</p> : null}
      {orders === null && !error ? <p className="text-lg font-bold text-[#b9aea0]">Загрузка…</p> : null}
      {orders?.length === 0 ? <p className="text-lg font-bold text-[#b9aea0]">Заказов нет.</p> : null}
      {current.length ? <ul className="grid gap-4">{current.map((order) => {
        const latest = isLatest(order);
        const live = latest && order.kind !== 'cancelled' && order.kind !== 'moved';
        return <FeedOrderCard key={order.id} order={order} latest={latest}
          highlight={focusOrder ? focusOrder.id === order.dispatch?.id : focusId === order.id}>
          <WorkEventList events={order.workflow} />
          {live && <CookActions dispatch={order.dispatch} problemId={order.id} onChanged={changed}
            reminder={canRemind ? `Заказ кухни · ${order.bathTitle}` : undefined} />}
        </FeedOrderCard>;
      })}</ul> : null}
      <WorkerHistory kind="kitchen" update={version} focusId={focusId && !orders?.some((order) => order.id === focusId) ? focusId : undefined} />
      </>}
    </div>
  );
}

type ScheduleDto = { date: string; baths: Array<{ bathId: string; bathTitle: string; intervals: Array<{ recordId: number; label: string; isNew: boolean }> }> };
const dayButton = (active: boolean) =>
  `inline-flex min-h-[52px] min-w-0 items-center justify-center gap-2 rounded-lg border px-3 text-lg font-extrabold transition-transform duration-150 ease-out active:scale-[0.97] ${
    active ? 'border-[#d6a15f] bg-[#d6a15f] text-[#15110d]' : 'border-[#d6a15f]/40 bg-[#15110d] text-[#f4eee4]'
  }`;

function WorkerSchedule({ initialDay }: { initialDay: 'today' | 'tomorrow' }) {
  const [day, setDay] = useState(initialDay);
  const [schedule, setSchedule] = useState<ScheduleDto | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [fresh, setFresh] = useState<Set<number>>(() => new Set());

  const load = useCallback(async (signal?: AbortSignal, fresh = false) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/worker/schedule?day=${day}${fresh ? '&fresh=1' : ''}`, { cache: 'no-store', signal });
      const data = (await response.json().catch(() => ({}))) as Partial<ScheduleDto> & { ok?: boolean; message?: string };
      if (!response.ok || !data.ok || !Array.isArray(data.baths) || !data.date) throw new Error(data.message || 'Расписание недоступно.');
      const marked = data.baths.flatMap((bath) => bath.intervals.filter((item) => item.isNew).map((item) => item.recordId));
      if (marked.length) setFresh((current) => new Set([...current, ...marked]));
      setSchedule({ date: data.date, baths: data.baths });
      setError('');
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : 'Нет связи.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [day]);

  useEffect(() => {
    const controller = new AbortController();
    setSchedule(null);
    void load(controller.signal);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(controller.signal); }, REFRESH_MS);
    return () => { controller.abort(); clearInterval(timer); };
  }, [load]);

  return <section className="grid gap-4" aria-labelledby="schedule-title">
    <h2 id="schedule-title" className="text-3xl font-extrabold">Бани на день</h2>
    <div className="grid grid-cols-[1fr_1fr_auto] gap-2" role="group" aria-label="День">
      <button type="button" className={dayButton(day === 'today')} aria-pressed={day === 'today'} onClick={() => setDay('today')}>Сегодня</button>
      <button type="button" className={dayButton(day === 'tomorrow')} aria-pressed={day === 'tomorrow'} onClick={() => setDay('tomorrow')}>Завтра</button>
      <button type="button" className={dayButton(false)} aria-label="Обновить" disabled={loading} onClick={() => void load(undefined, true)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-6 w-6 shrink-0 text-[#d6a15f] ${loading ? 'motion-safe:animate-spin' : ''}`}
          fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" /><path d="M4 3v5h5" /><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" /><path d="M20 21v-5h-5" />
        </svg>
        <span className="max-[379px]:sr-only">Обновить</span>
      </button>
    </div>
    {schedule && <p className="text-lg font-bold">{schedule.date.split('-').reverse().join('.')} · Владивосток</p>}
    {error && <p role="alert" className="text-base font-semibold text-[#f0b45e]">{error}</p>}
    {!schedule && !error && <p role="status" className="text-lg font-bold text-[#b9aea0]">Загрузка…</p>}
    {schedule && <>
      <h3 className="text-2xl font-extrabold">Брони</h3>
      {schedule.baths.length === 0 ? <p className="text-lg font-bold text-[#b9aea0]">Броней нет</p> : <ul className="grid gap-3">
        {schedule.baths.map((bath) => <li key={bath.bathId} className="rounded-lg border border-[#d6a15f]/40 bg-[#15110d] px-5 py-4">
          <h4 className="break-words text-xl font-extrabold">{bath.bathTitle}</h4>
          <ul className="mt-1 grid gap-1">{bath.intervals.map((item) => <li key={item.recordId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-3xl font-extrabold tabular-nums text-[#d6a15f]">{item.label}</span>
            {fresh.has(item.recordId) && <span className="rounded-md border border-[#d6a15f] px-2 py-0.5 text-sm font-extrabold uppercase tracking-[0.08em] text-[#f4eee4]">Новая</span>}
          </li>)}</ul>
        </li>)}
      </ul>}
    </>}
  </section>;
}

export default function WorkerPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [tab, setTab] = useState<Tab>('cleaning');
  const [focusId, setFocusId] = useState<string>();
  const [focusOrder, setFocusOrder] = useState<{ id: number; date: string }>();
  const [scheduleDay, setScheduleDay] = useState<'today' | 'tomorrow'>('today');

  useEffect(() => {
    let ignore = false;
    fetch('/api/admin/session', { cache: 'no-store' })
      .then((response) => response.json() as Promise<Session>)
      .then((payload) => {
        if (ignore) return;
        const allowed = payload.authenticated && ['worker', 'owner', 'director', 'admin'].includes(payload.role ?? '');
        if (!allowed) {
          window.location.replace('/admin/calendar-note');
          return;
        }
        setSession(payload);
        const query = new URLSearchParams(window.location.search);
        const selected = query.get('tab');
        if (selected === 'cleaning' || selected === 'kitchen' || selected === 'schedule' || selected === 'chat' || selected === 'tasks') setTab(selected);
        setFocusId(query.get('task') ?? undefined);
        if (query.get('day') === 'tomorrow') setScheduleDay('tomorrow');
        const order = Number(query.get('order'));
        const date = query.get('date') ?? '';
        if (Number.isSafeInteger(order) && order > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date)) setFocusOrder({ id: order, date });
      })
      .catch(() => { if (!ignore) window.location.replace('/admin/calendar-note'); });
    return () => { ignore = true; };
  }, []);

  async function logout() {
    await fetch('/api/admin/logout', { method: 'POST' }).catch(() => undefined);
    window.location.assign('/admin/calendar-note');
  }

  if (!session) {
    return <main className="admin-page min-h-screen bg-[#080706] px-4 py-20 text-center text-base font-bold text-[#b9aea0]">Проверка доступа…</main>;
  }

  const isWorker = session.role === 'worker';
  const tabs: Array<[Tab, string]> = [];
  if (!isWorker || session.permissions?.cleaning) tabs.push(['cleaning', 'Уборка']);
  if (!isWorker || session.permissions?.kitchen) tabs.push(['kitchen', 'Кухня']);
  if (isWorker && session.permissions?.schedule) tabs.push(['schedule', 'Бани на день']);
  if (isWorker) tabs.push(['tasks', 'Задачи'], ['chat', 'Чат команды']);
  const active = tabs.some(([key]) => key === tab) ? tab : tabs[0]?.[0];

  return (
    <main className="admin-page min-h-screen bg-[#080706] px-4 pb-12 pt-6 text-[#f4eee4] sm:px-6">
      <div className="mx-auto grid w-full max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
        <header className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-extrabold uppercase tracking-[0.18em] text-[#d6a15f]">Баня Море</p>
            <p className="truncate text-xl font-extrabold">{session.name || session.login}</p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-lg border border-[#d6a15f]/50 px-4 text-base font-extrabold uppercase tracking-[0.08em] text-[#f4eee4]"
          >
            Выйти
          </button>
        </header>

        <StaffPushSettings />

        {tabs.length > 1 ? (
          <div className="flex flex-wrap gap-2" role="tablist">
            {tabs.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={active === key} className={pillButton(active === key)} onClick={() => { setTab(key); setFocusId(undefined); setFocusOrder(undefined); setScheduleDay('today'); }}>
                {label}
              </button>
            ))}
          </div>
        ) : null}

        <div key={active ?? 'none'} className="app-rise">
          {!active ? <p className="text-lg font-bold text-[#b9aea0]">Вам пока не назначены задачи. Обратитесь к владельцу.</p> : null}
          {active === 'cleaning' ? <CleaningBoard focusId={focusId} canRemind={!isWorker} /> : null}
          {active === 'kitchen' ? <KitchenFeed focusId={focusId} focusOrder={focusOrder} canRemind={!isWorker} /> : null}
          {active === 'schedule' ? <WorkerSchedule initialDay={scheduleDay} /> : null}
          {active === 'tasks' ? <TeamTasks /> : null}
          {active === 'chat' ? <TeamChat /> : null}
        </div>
      </div>
    </main>
  );
}
