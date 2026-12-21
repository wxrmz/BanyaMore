'use client';

import { useEffect, useState } from 'react';
import type { WorkEvent } from '@/lib/workEvents';
import type { CleaningHistoryEntry } from '@/lib/cleaning';
import type { KitchenEventDto } from '@/lib/kitchen';
import { inputClass } from '@/components/finance/FinanceShell';
import { vladDateTime } from './yclients/shared';
import { FeedOrderCard } from '@/components/kitchen/KitchenOrderCard';

export function WorkEventList({ events }: { events?: WorkEvent[] }) {
  if (!events?.length) return null;
  return <ul className="mt-2 grid gap-1 text-sm text-[#b9aea0]">{events.map((item, index) => (
    <li key={`${item.at}-${index}`}>{vladDateTime(item.at)} · {item.by} · {item.action === 'start' ? 'Начал(а)' : item.action === 'done' ? 'Завершил(а)' : `Проблема · ${item.text}`}</li>
  ))}</ul>;
}

export default function WorkerHistory({ kind, update = 0, focusId }: { kind: 'cleaning' | 'kitchen'; update?: number; focusId?: string }) {
  const [open, setOpen] = useState(Boolean(focusId));
  const [entries, setEntries] = useState<CleaningHistoryEntry[] | null>(null);
  const [orders, setOrders] = useState<KitchenEventDto[] | null>(null);
  const [bath, setBath] = useState('');
  const [baths, setBaths] = useState<Array<{ id: string; title: string }>>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch(`/api/worker/${kind}?view=history${kind === 'cleaning' && bath ? `&bath=${encodeURIComponent(bath)}` : ''}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message || 'История недоступна.');
        if (controller.signal.aborted) return;
        setError('');
        setEntries(payload.history ?? null);
        setOrders(payload.orders ?? null);
        if (payload.baths) setBaths(payload.baths);
      }).catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [open, kind, update, bath]);
  useEffect(() => { if (focusId) setOpen(true); }, [focusId]);
  useEffect(() => {
    if (focusId) (document.getElementById(`history-${focusId}`) ?? document.getElementById(`task-${focusId}`))?.scrollIntoView({ block: 'center' });
  }, [focusId, entries, orders]);
  return <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="rounded border border-[#d6a15f]/35 p-4">
    <summary className="cursor-pointer py-2 text-lg font-extrabold">{kind === 'cleaning' ? 'История уборок' : 'История заказов'}</summary>
    {error && <p role="alert">{error}</p>}
    {open && !error && !entries && !orders && <p role="status">Загрузка истории…</p>}
    {entries && <>
      <label className="my-2 flex flex-wrap items-center gap-2">Баня
        <select className={inputClass} value={bath} onChange={(event) => setBath(event.target.value)}>
          <option value="">Все бани</option>{baths.map(({ id, title }) => <option value={id} key={id}>{title}</option>)}
        </select>
      </label>
      {entries.map((item) => (
        <section className="border-t border-white/15 py-2" key={item.id} id={`history-${item.id}`}>
          <h3 className="font-bold">{item.bathTitle} · {vladDateTime(item.bookingEnd)} · {item.status === 'done' ? 'Завершена' : item.status === 'problem' ? 'Проблема' : item.status === 'cancelled' ? 'Отменена' : 'В работе'}</h3>
          {item.cancelledAt && <p>Отмена · {vladDateTime(item.cancelledAt)}</p>}
          <WorkEventList events={item.events} />
        </section>
      ))}
    </>}
    {orders?.length ? <ul className="mt-3 grid gap-3">{orders.map((order) => <FeedOrderCard key={order.id} order={order} highlight={focusId === order.id}><WorkEventList events={order.workflow} /></FeedOrderCard>)}</ul> : null}
    {(entries?.length === 0 || orders?.length === 0) && <p className="mt-2">История пуста.</p>}
  </details>;
}
