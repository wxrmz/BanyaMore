'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { KitchenEventDto } from '@/lib/kitchen';
import WorkerReminder from '@/components/admin/WorkerReminder';

export type DispatchDto = { id: number; bathTitle: string; date: string; readyClock: string; sentClock: string; status: 'sent' | 'accepted' | 'done';
  statusLabel: string; comment: string | null; items: Array<{ name: string; qty: number; weight: string | null }> };
export type FeedOrder = KitchenEventDto & { dispatch?: DispatchDto };

export const REFRESH_MS = 20_000;
const vladDate = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vladivostok' }).format(new Date(ms));
export const vladToday = () => vladDate(Date.now());
export const workToday = () => vladDate(Date.now() - 6 * 60 * 60_000);
export const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
export const recordIdOf = (order: FeedOrder) => order.id.split('-v')[0];
const dayMonth = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}`;
const readyLabel = (iso: string) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Vladivostok', day: '2-digit', month: '2-digit',
  hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

export const SEGMENT_ROW = 'grid grid-cols-[minmax(max-content,1fr)_minmax(max-content,1fr)_minmax(0,1.6fr)] gap-2';
export const segmentButton = (active: boolean) =>
  `inline-flex min-h-[52px] min-w-0 items-center justify-center rounded-lg border px-2 py-1 text-center text-[15px] font-extrabold leading-tight transition-transform duration-150 ease-out active:scale-[0.97] max-[359px]:text-sm ${
    active ? 'border-[#d6a15f] bg-[#d6a15f] text-[#15110d]' : 'border-[#d6a15f]/40 bg-[#15110d] text-[#f4eee4]'
  }`;
const ACTION_TONES = { fill: 'border-[#d6a15f] bg-[#d6a15f] text-[#15110d]', strong: 'border-[#d6a15f] bg-[#2a1f14] text-[#f4eee4]',
  plain: 'border-[#d6a15f]/35 bg-transparent text-[#f4eee4]' };
const actionButton = (tone: keyof typeof ACTION_TONES) =>
  `inline-flex min-h-[52px] w-full items-center justify-center rounded-lg border px-4 text-lg font-extrabold transition-transform duration-150 ease-out active:scale-[0.98] disabled:opacity-60 ${ACTION_TONES[tone]}`;

export function useKitchenList<T>(url: string | null) {
  const [state, setState] = useState<{ url: string | null; orders: T[] | null }>({ url, orders: null });
  const [error, setError] = useState('');
  const [failing, setFailing] = useState(false);
  const active = useRef(url);
  useEffect(() => { active.current = url; }, [url]);
  const load = useCallback(async () => {
    if (!url) return;
    try {
      const response = await fetch(url, { cache: 'no-store' });
      const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; orders?: T[]; failing?: boolean };
      if (active.current !== url) return;
      if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось загрузить заказы.');
      setState({ url, orders: payload.orders ?? [] });
      setFailing(Boolean(payload.failing));
      setError('');
    } catch (cause) { if (active.current === url) setError(cause instanceof Error ? cause.message : 'Нет связи.'); }
  }, [url]);
  useEffect(() => {
    setError('');
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);
  const orders = state.url === url ? state.orders : null;
  const setOrders = (update: (list: T[] | null) => T[] | null) => setState((current) => ({ ...current, orders: update(current.orders) }));
  return { orders, setOrders, error, failing, reload: load };
}

export function latestPerRecord(orders: FeedOrder[], keep?: string) {
  const seen = new Set<string>();
  return orders.filter((order) => {
    const key = recordIdOf(order);
    if (seen.has(key)) return order.id === keep;
    seen.add(key);
    return true;
  });
}

type Badge = { label: string; tone: 'changed' | 'accepted' | 'cancelled' | 'neutral' };
const BADGE_TONES: Record<Badge['tone'], string> = {
  changed: 'bg-[#e9ad62] text-[#15110d]',
  accepted: 'bg-[#8fae8b] text-[#15110d]',
  cancelled: 'bg-[#e07a6c] text-[#15110d]',
  neutral: 'border border-[#d6a15f]/50 text-[#f4eee4]',
};
const statusBadge = (dispatch: DispatchDto): Badge => ({ label: dispatch.statusLabel, tone: dispatch.status === 'sent' ? 'neutral' : 'accepted' });

type Item = { name: string; qty: number; weight: string | null };
type Change = { name: string; weight: string | null; before: number; after: number };
type CardView = {
  anchor: string; bathTitle: string; badges: Badge[]; ready: string | null; ordered: string;
  items: Item[]; changes: Change[]; gone: boolean; comment: string | null; note?: ReactNode;
};

function Card({ view, highlight, children }: { view: CardView; highlight?: boolean; children?: ReactNode }) {
  const sameItem = (a: { name: string; weight: string | null }, b: { name: string; weight: string | null }) => a.name === b.name && a.weight === b.weight;
  const rows = [...view.items, ...view.changes.filter((change) => !view.items.some((item) => sameItem(item, change)))
    .map((change) => ({ name: change.name, weight: change.weight, qty: change.after }))];
  const tone = view.gone ? 'border-[#e07a6c]/70' : view.badges.some((badge) => badge.tone === 'changed') ? 'border-[#7fb3d5]/60' : 'border-[#d6a15f]/45';
  return (
    <li id={view.anchor} className={`app-rise min-w-0 rounded-xl border bg-[#15110d] p-4 transition-shadow duration-500 sm:p-5 ${tone} ${
      highlight ? 'shadow-[0_0_0_3px_#f6bb71]' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="min-w-0 break-words text-2xl font-extrabold leading-tight">{view.bathTitle}</h3>
        {view.badges.map((badge) => <span key={badge.label}
          className={`rounded-lg px-2.5 py-1 text-sm font-extrabold ${BADGE_TONES[badge.tone]}`}>{badge.label}</span>)}
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-[#b9aea0]">
        {view.ready && <span>Готовность <b className="text-lg tabular-nums text-[#f4eee4]">{view.ready}</b></span>}
        {view.ready && <span aria-hidden="true" className="text-[#b9aea0]/60 max-[399px]:hidden">|</span>}
        <span>Заказ <b className="text-lg tabular-nums text-[#f4eee4]">{view.ordered}</b></span>
      </p>
      {view.note}
      <div className="mt-3 border-t border-[#b9aea0]/25 pt-3">
        <p className="text-sm font-bold uppercase tracking-[0.12em] text-[#b9aea0]">{view.gone ? 'Был заказ' : 'Состав заказа'}</p>
        <ul className="mt-2 grid gap-2 text-lg">
          {rows.map((item) => {
            const change = view.changes.find((candidate) => sameItem(candidate, item));
            return <li key={`${item.name}-${item.weight}`} className="min-w-0">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words">{item.name}{item.weight ? <span className="text-[#b9aea0]"> · {item.weight}</span> : null}</span>
                <b className="shrink-0 tabular-nums">{item.qty} шт.</b>
              </div>
              {change && !view.gone && <p className="text-[15px] font-bold text-[#f0b45e]">Количество изменено: <span className="whitespace-nowrap">{change.before} → {change.after} шт.</span></p>}
            </li>;
          })}
        </ul>
        {view.comment && !view.gone ? <p className="mt-3 break-words text-lg">Комментарий: {view.comment}</p> : null}
      </div>
      {children}
    </li>
  );
}

export function FeedOrderCard({ order, latest = true, highlight, children }: { order: FeedOrder; latest?: boolean; highlight?: boolean; children?: ReactNode }) {
  const gone = order.kind === 'cancelled' || order.kind === 'moved';
  const sent = latest && !gone && order.dispatch ? order.dispatch : null;
  const badges: Badge[] = [];
  if (order.kind === 'changed') badges.push({ label: 'Изменён', tone: 'changed' });
  if (order.kind === 'cancelled') badges.push({ label: 'Отменён', tone: 'cancelled' });
  if (order.kind === 'moved') badges.push({ label: 'Перенесён', tone: 'cancelled' });
  if (!gone && order.dispatch) badges.push(statusBadge(order.dispatch));
  else if (!gone && order.workflow?.some((event) => event.action === 'done')) badges.push({ label: 'Завершён', tone: 'accepted' });
  const view: CardView = {
    anchor: `task-${order.id}`,
    bathTitle: order.bathTitle, badges, gone, ordered: order.time,
    ready: order.readyAt ? readyLabel(order.readyAt) : order.dispatch ? `${dayMonth(order.dispatch.date)}, ${order.dispatch.readyClock}` : null,
    items: sent ? sent.items : order.items, comment: sent ? sent.comment : order.comment, changes: order.changes,
    note: <>
      {latest && order.dispatch ? <span id={`order-${order.dispatch.id}`} className="block scroll-mt-24" /> : null}
      {order.movedFrom ? <p className="mt-1 text-base text-[#b9aea0]">Перенесён из: {order.movedFrom}</p> : null}
      {order.movedTo ? <p className="mt-1 text-lg font-bold text-[#f0a08a]">Перенесён на: {order.movedTo}</p> : null}
    </>,
  };
  return <Card view={view} highlight={highlight}>{children}</Card>;
}

export function DispatchOrderCard({ order, highlight, children }: { order: DispatchDto; highlight?: boolean; children?: ReactNode }) {
  return <Card highlight={highlight} view={{ anchor: `order-${order.id}`, bathTitle: order.bathTitle, badges: [statusBadge(order)], gone: false,
    ready: `${dayMonth(order.date)}, ${order.readyClock}`, ordered: order.sentClock, items: order.items, changes: [], comment: order.comment }}>{children}</Card>;
}

export function CookActions({ dispatch, problemId, onChanged, reminder }: {
  dispatch?: DispatchDto; problemId?: string; onChanged: (order?: DispatchDto) => void; reminder?: string;
}) {
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState(false);
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const post = async (body: object, done: (result: { order?: DispatchDto }) => void) => {
    if (pending) return;
    setPending(true);
    setMessage('');
    try {
      const response = await fetch('/api/worker/kitchen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Не удалось обновить заказ.');
      done(result);
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Не удалось обновить заказ.'); }
    finally { setPending(false); }
  };
  const status = (action: 'accept' | 'complete') => dispatch && void post({ order: dispatch.id, action }, (result) => onChanged(result.order));
  return <div className="mt-4 grid gap-2">
    {dispatch?.status === 'sent' && <button type="button" disabled={pending} className={actionButton('fill')}
      onClick={() => status('accept')}>Принять заказ</button>}
    {dispatch && dispatch.status !== 'done' && <button type="button" disabled={pending} className={actionButton(dispatch.status === 'accepted' ? 'strong' : 'plain')}
      onClick={() => status('complete')}>Завершить заказ</button>}
    {problemId && <button type="button" disabled={pending} aria-expanded={problem} className={actionButton('plain')}
      onClick={() => setProblem((value) => !value)}>Сообщить о проблеме</button>}
    {problem && problemId && <form className="grid gap-2" onSubmit={(event) => {
      event.preventDefault();
      void post({ id: problemId, action: 'problem', text }, () => { setProblem(false); setText(''); onChanged(); });
    }}>
      <label className="grid gap-1 text-base font-bold">Описание проблемы
        <textarea className="min-h-[96px] rounded-lg border border-[#d6a15f]/35 bg-[#0f0c09] p-3 text-base font-normal" value={text}
          onChange={(event) => setText(event.target.value)} maxLength={300} required />
      </label>
      <button disabled={pending || !text.trim()} className={actionButton('fill')}>Отправить администратору</button>
    </form>}
    {reminder && problemId && <WorkerReminder kind="kitchen" task={problemId} initial={reminder} />}
    {message && <p role="alert" className="text-[#f0b45e]">{message}</p>}
  </div>;
}
