'use client';

import { useEffect, useState } from 'react';
import { WorkEventList } from '@/components/admin/WorkerHistory';
import { DispatchOrderCard, FeedOrderCard, latestPerRecord, nextDay, segmentButton, useKitchenList, workToday,
  type DispatchDto, type FeedOrder } from './KitchenOrderCard';

type View = 'current' | 'upcoming' | 'history';
const LABELS: Record<View, string> = { current: 'Текущие', upcoming: 'Предстоящие', history: 'История' };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export default function AdminKitchen() {
  const [view, setView] = useState<View>('current');
  const [dates, setDates] = useState(() => ({ upcoming: nextDay(workToday()), history: workToday() }));
  const [focus, setFocus] = useState<number>();

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const order = Number(query.get('order'));
    const date = query.get('date') ?? '';
    if (!Number.isSafeInteger(order) || order < 1 || !ISO_DATE.test(date)) return;
    const today = workToday();
    const target: View = date === today ? 'current' : date > today ? 'upcoming' : 'history';
    setView(target);
    if (target !== 'current') setDates((current) => ({ ...current, [target]: date }));
    setFocus(order);
  }, []);

  const url = view === 'current' ? '/api/worker/kitchen?day=today'
    : `/api/worker/kitchen?view=${view}&date=${view === 'upcoming' ? dates.upcoming : dates.history}`;
  const { orders, error, failing } = useKitchenList<FeedOrder | DispatchDto>(url);

  useEffect(() => {
    if (focus) document.getElementById(`order-${focus}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focus, orders]);

  const list = orders ?? [];
  const feed = view === 'upcoming' ? [] : latestPerRecord(list as FeedOrder[]);
  const empty = orders?.length === 0 ? (view === 'history' ? 'Завершённых и отменённых заказов нет.' : 'Заказов нет.') : '';
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-[repeat(3,minmax(max-content,1fr))] gap-2" role="group" aria-label="Заказы кухни">
        {(Object.keys(LABELS) as View[]).map((key) => (
          <button key={key} type="button" aria-pressed={view === key} className={segmentButton(view === key)}
            onClick={() => { setView(key); setFocus(undefined); }}>{LABELS[key]}</button>
        ))}
      </div>
      {view !== 'current' && <label className="grid gap-1 text-base font-bold">Дата
        <input type="date" className="min-h-[48px] rounded-lg border border-[#d6a15f]/40 bg-[#15110d] px-3 text-lg"
          value={dates[view]} min={view === 'upcoming' ? nextDay(workToday()) : undefined} max={view === 'history' ? workToday() : undefined}
          onChange={(event) => { const value = event.target.value; if (value) setDates((current) => ({ ...current, [view]: value })); }} />
      </label>}
      {error ? <p role="alert" className="text-base font-semibold text-[#f0b45e]">{error}</p> : null}
      {failing ? <p className="text-base font-semibold text-[#f0b45e]">Нет связи с YCLIENTS — данные могут отставать.</p> : null}
      {orders === null && !error ? <p role="status" className="text-lg font-bold text-[#b9aea0]">Загрузка…</p> : null}
      {empty ? <p className="text-lg font-bold text-[#b9aea0]">{empty}</p> : null}
      {list.length ? <ul className="grid gap-4">
        {view === 'upcoming'
          ? (list as DispatchDto[]).map((order) => <DispatchOrderCard key={order.id} order={order} highlight={focus === order.id} />)
          : feed.map((order) => <FeedOrderCard key={order.id} order={order} highlight={focus !== undefined && order.dispatch?.id === focus}>
            <WorkEventList events={order.workflow} />
          </FeedOrderCard>)}
      </ul> : null}
    </div>
  );
}
