'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BATH_IDS, BATH_NAMES } from '@/lib/freeWindows';
import type { InboxMessage, Watch } from '@/lib/clientSubscribers';
import { vladivostokDate } from '@/lib/vladivostokTime';

const field = 'mt-1 block w-full min-w-0 rounded-lg border border-[#d6a15f]/40 bg-[#100c08] px-2 py-3';
const button = 'rounded-xl border border-[#d6a15f]/50 px-4 py-3 font-bold text-[#f6c587] disabled:opacity-50';
const stamp = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Vladivostok', dateStyle: 'short', timeStyle: 'short' });

export default function ClientInbox({ id, enabled }: { id: string; enabled: boolean }) {
  const [data, setData] = useState<{messages: InboxMessage[]; watches: Watch[]}>();
  const [active, setActive] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const pending = useRef(false);
  const load = useCallback(async (body?: Record<string, unknown>) => {
    if (pending.current) return;
    if (body) pending.current = true;
    const current = ++request.current;
    try {
      if (body) { setBusy(true); setStatus('Проверяем расписание…'); }
      const res = await fetch('/api/app/inbox', { cache: 'no-store', method: body ? 'POST' : 'GET',
        headers: { 'X-Subscriber-Id': id, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await res.json();
      if (current !== request.current) return;
      if (!result.ok) throw new Error(result.message);
      setData(result);
      if (body) setStatus(body.remove ? 'Запрос отменён.' : 'Сообщим, когда весь интервал освободится.');
    } catch (error) { setStatus(error instanceof Error ? error.message : 'История временно недоступна.'); }
    finally { if (body) {pending.current = false; setBusy(false);} }
  }, [id]);
  useEffect(() => {
    setActive(new URLSearchParams(location.search).get('notification') ?? '');
    void load();
    const refresh = () => { if (!document.hidden && !pending.current) void load(); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [load, enabled]);
  const selected = data?.messages.find(m => m.id === active);
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) detail.current?.scrollIntoView({block:'start'});
  }, [selected?.id]);
  useEffect(() => {
    if (!active || selected) return;
    const timer = window.setTimeout(() => void load(), 2500);
    return () => window.clearTimeout(timer);
  }, [active, !!selected, load]);
  return <div className="mt-5 grid min-w-0 gap-4 border-t border-[#d6a15f]/25 pt-4">
    <h3 className="text-xl font-bold">Мои уведомления</h3>
    {selected && <div ref={detail} className="scroll-mt-24 break-words rounded-xl bg-black/40 p-4">
      <h4 className="text-lg font-bold text-[#f6c587]">{selected.title}</h4>
      <p className="text-sm">{stamp.format(new Date(selected.at))}</p>
      {selected.image && <img className="mt-3 rounded-xl" src={selected.image} alt="" />}
      <p className="my-4 whitespace-pre-wrap">{selected.body}</p>
      <div className="flex flex-wrap gap-2">
        {selected.url !== '/app' && <a className={button} href={selected.url}>{selected.url.includes('#post-') ? 'К публикации' : 'Перейти'}</a>}
        <button className={button} onClick={() => {setActive(''); history.replaceState(history.state,'','/app#notifications');}}>Закрыть</button>
      </div>
    </div>}
    <details onToggle={e => { if (e.currentTarget.open) void load(); }}>
      <summary className="cursor-pointer py-2 font-bold text-[#f6c587]">История уведомлений ({data?.messages.length ?? 0})</summary>
      {!data?.messages.length && <p>Пока нет сообщений.</p>}
      {data?.messages.map(m => <button key={m.id} onClick={() => setActive(m.id)} className="block w-full border-b border-white/10 py-3 text-left">
        <small className="block text-[#cbbfac]">{stamp.format(new Date(m.at))}</small>{m.title}</button>)}
    </details>
    {enabled ? <details>
      <summary className="cursor-pointer py-2 font-bold text-[#f6c587]">Сообщить, когда время освободится</summary>
      <form className="mt-3 grid gap-3" onSubmit={e => {e.preventDefault(); if (!busy) void load(Object.fromEntries(new FormData(e.currentTarget)));}}>
        <label>Баня<select name="bath" className={field}>{BATH_IDS.map(b => <option key={b} value={b}>{BATH_NAMES[b]}</option>)}</select></label>
        <label>Дата<input required type="date" name="date" min={vladivostokDate()} className={field} /></label>
        <div className="grid grid-cols-2 gap-3">{['from','to'].map((name,i) => <label key={name} className="min-w-0">{i ? 'До' : 'С'}
          <input required type="time" step={1800} name={name} defaultValue={i ? '14:00' : '12:00'} className={field} /></label>)}</div>
        <p className="text-sm text-[#cbbfac]">Время Владивостока. От 2 до 10 часов, шаг 30 минут. Уведомление придёт один раз, включая ночные часы.</p>
        <button disabled={busy} className={button}>Следить за временем</button>
      </form>
    </details> : <p>Чтобы следить за конкретным временем, включите уведомления о свободных окнах.</p>}
    {data?.watches.map(w => <div key={w.key} className="flex flex-wrap items-center justify-between gap-2">
      {BATH_NAMES[w.bath]} · {w.date.split('-').reverse().join('.')} · {w.from}–{w.to}
      <button className={button} disabled={busy} onClick={() => void load({remove:w.key})}>Отменить</button>
    </div>)}
    <p role="status">{status}</p>
  </div>;
}
