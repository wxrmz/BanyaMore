'use client';

import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { AdminRole } from '@/lib/adminRoles';
import type { ChatMessage } from '@/lib/teamChat';
import { vladivostokDate, VLADIVOSTOK_TIME_ZONE } from '@/lib/vladivostokTime';

const POLL_MS = 5_000;
const MAX_TEXT = 1000;
const MAX_KEEP = 500;
const BADGE: Partial<Record<AdminRole, string>> = { admin: 'Админ', owner: 'Владелец', director: 'Директор' };

const timeOf = (at: number) => new Intl.DateTimeFormat('ru-RU', { timeZone: VLADIVOSTOK_TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(at);
const dayLabel = (at: number) => {
  const day = vladivostokDate(new Date(at));
  if (day === vladivostokDate()) return 'Сегодня';
  if (day === vladivostokDate(new Date(Date.now() - 86_400_000))) return 'Вчера';
  return new Intl.DateTimeFormat('ru-RU', { timeZone: VLADIVOSTOK_TIME_ZONE, day: 'numeric', month: 'long', year: 'numeric' }).format(at);
};
const nearBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 120;

function BellIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-8 w-8 shrink-0 text-[#d6a15f]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" /><path d="M10 20a2.2 2.2 0 0 0 4 0" />
  </svg>;
}

export function BellBanner({ title, detail, onOpen, arrow = false }: { title: string; detail: string; onOpen: () => void; arrow?: boolean }) {
  return <button type="button" onClick={onOpen}
    className="flex min-h-[72px] w-full min-w-0 items-center gap-4 rounded-xl border border-[#d6a15f]/45 bg-[#15110d] px-5 py-3 text-left transition-transform duration-150 ease-out active:scale-[0.98] motion-safe:animate-[app-rise_320ms_cubic-bezier(0.22,1,0.36,1)_both]">
    <BellIcon />
    <span aria-hidden="true" className="h-10 w-px shrink-0 bg-[#d6a15f]/40" />
    <span className="grid min-w-0 flex-1">
      <span className="break-words text-lg font-extrabold leading-snug">{title}</span>
      <span className="truncate text-base text-[#b9aea0]">{detail}</span>
    </span>
    {arrow && <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-[#d6a15f]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m9 6 6 6-6 6" /></svg>}
  </button>;
}

export function Heading({ as: Tag = 'h2', children }: { as?: 'h1' | 'h2'; children: ReactNode }) {
  return <Tag className="text-3xl font-extrabold sm:text-4xl">{children}</Tag>;
}

export default function TeamChat({ headingAs = 'h2' }: { headingAs?: 'h1' | 'h2' }) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [me, setMe] = useState('');
  const [readId, setReadId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [highlight, setHighlight] = useState('');
  const lastId = useRef<string | undefined>(undefined);
  const firstLoad = useRef(true);
  const meRef = useRef('');

  const storageKey = me ? `team-chat-read:${me}` : '';
  const markRead = useCallback((id: string | undefined) => {
    if (!id || !storageKey) return;
    setReadId(id);
    try { localStorage.setItem(storageKey, id); } catch {}
  }, [storageKey]);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const after = lastId.current ? `?after=${encodeURIComponent(lastId.current)}` : '';
      const response = await fetch(`/api/team/chat${after}`, { cache: 'no-store', signal });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; me?: string; messages?: ChatMessage[]; message?: string };
      if (!response.ok || !data.ok || !Array.isArray(data.messages)) throw new Error(data.message || 'Чат недоступен.');
      const stick = !firstLoad.current && nearBottom();
      if (data.me && data.me !== meRef.current) {
        meRef.current = data.me;
        setMe(data.me);
        try { setReadId(localStorage.getItem(`team-chat-read:${data.me}`)); } catch {}
      }
      const incoming = data.messages;
      if (incoming.length) lastId.current = incoming[incoming.length - 1].id;
      setMessages((current) => {
        const known = new Set((current ?? []).map((item) => item.id));
        return [...(current ?? []), ...incoming.filter((item) => !known.has(item.id))].slice(-MAX_KEEP);
      });
      setError('');
      if (stick && incoming.length) requestAnimationFrame(() => window.scrollTo({ top: document.documentElement.scrollHeight }));
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : 'Нет связи.');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(controller.signal); }, POLL_MS);
    return () => { controller.abort(); clearInterval(timer); };
  }, [load]);

  const list = messages ?? [];
  const readIndex = readId ? list.findIndex((item) => item.id === readId) : -1;
  const unread = list.slice(readIndex + 1).filter((item) => item.authorKey !== me);
  const latestUnread = me ? unread[unread.length - 1] : undefined;

  useEffect(() => {
    if (!messages || !me || !firstLoad.current) return;
    firstLoad.current = false;
    if (!latestUnread) requestAnimationFrame(() => window.scrollTo({ top: document.documentElement.scrollHeight }));
  }, [messages, me, latestUnread]);

  useEffect(() => {
    if (!latestUnread) return;
    const onScroll = () => { if (nearBottom()) markRead(list[list.length - 1]?.id); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [latestUnread, list, markRead]);

  function openUnread() {
    if (!latestUnread) return;
    document.getElementById(`chat-${latestUnread.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setHighlight(latestUnread.id);
    markRead(list[list.length - 1]?.id);
  }

  async function send() {
    const value = text.trim();
    if (!value || sending) return;
    if (value.length > MAX_TEXT) { setError(`Сообщение длиннее ${MAX_TEXT} символов.`); return; }
    setSending(true);
    try {
      const response = await fetch('/api/team/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: value }) });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string | ChatMessage };
      if (!response.ok || !data.ok || typeof data.message !== 'object') throw new Error(typeof data.message === 'string' ? data.message : 'Не удалось отправить.');
      setText('');
      setError('');
      await load();
      markRead(lastId.current);
      requestAnimationFrame(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Нет связи.');
    } finally {
      setSending(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  }

  let previousDay = '';
  return <section className="grid min-w-0 gap-4" aria-label="Чат команды">
    <Heading as={headingAs}>Чат команды</Heading>
    {latestUnread && <BellBanner title="Новое сообщение"
      detail={`${latestUnread.name}${BADGE[latestUnread.role] ? ` · ${BADGE[latestUnread.role]}` : ''}`} onOpen={openUnread} />}
    {messages === null && !error && <p role="status" className="text-lg font-bold text-[#b9aea0]">Загрузка…</p>}
    {messages?.length === 0 && <p className="text-lg font-bold text-[#b9aea0]">Сообщений пока нет. Напишите первым.</p>}
    <ol className="grid min-w-0 gap-3" aria-live="polite">
      {list.map((item) => {
        const day = dayLabel(item.at);
        const divider = day !== previousDay;
        previousDay = day;
        const badge = BADGE[item.role];
        const owner = item.role === 'owner' || item.role === 'director';
        return <li key={item.id} className="grid min-w-0 gap-3">
          {divider && <div className="flex items-center gap-4 py-1 text-base text-[#b9aea0]" role="separator" aria-label={day}>
            <span className="h-px flex-1 bg-[#d6a15f]/30" /><span>{day}</span><span className="h-px flex-1 bg-[#d6a15f]/30" />
          </div>}
          <article id={`chat-${item.id}`} className={`min-w-0 scroll-mt-24 rounded-xl border px-5 py-4 transition-shadow duration-300 ${
            owner ? 'border-[#f0b45e] bg-[linear-gradient(135deg,#6b4317,#3b250f)]' : 'border-[#d6a15f]/35 bg-[#15110d]'
          } ${highlight === item.id ? 'shadow-[0_0_0_3px_#f6bb71]' : ''}`}>
            <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 className="break-words text-lg font-extrabold">{item.name}</h3>
              {badge && <span className={`rounded-lg border px-2.5 py-0.5 text-sm font-bold ${owner ? 'border-[#f0b45e] bg-[#d6a15f]/20 text-[#f6d3a3]' : 'border-[#d6a15f] text-[#d6a15f]'}`}>{badge}</span>}
            </header>
            <p className="mt-1 whitespace-pre-wrap break-words text-lg leading-snug [overflow-wrap:anywhere]">{item.text}</p>
            <time dateTime={new Date(item.at).toISOString()} className={`mt-1 block text-base tabular-nums ${owner ? 'text-[#e2c9a6]' : 'text-[#b9aea0]'}`}>{timeOf(item.at)}</time>
          </article>
        </li>;
      })}
    </ol>
    <form className="sticky bottom-0 z-10 -mx-1 bg-[#080706]/95 px-1 pb-[max(12px,env(safe-area-inset-bottom))] pt-2 backdrop-blur"
      onSubmit={(event) => { event.preventDefault(); void send(); }}>
      {error && <p role="alert" className="mb-2 text-base font-semibold text-[#f0b45e]">{error}</p>}
      <div className="flex min-w-0 items-end gap-2 rounded-xl border border-[#d6a15f]/45 bg-[#15110d] py-1 pl-4 pr-1 focus-within:border-[#d6a15f]">
        <label htmlFor="team-chat-input" className="sr-only">Написать сообщение</label>
        <textarea id="team-chat-input" rows={1} value={text} maxLength={MAX_TEXT} placeholder="Написать сообщение"
          onChange={(event) => setText(event.target.value)} onKeyDown={onKeyDown}
          className="max-h-40 min-h-[48px] min-w-0 flex-1 resize-none bg-transparent py-3 text-lg text-[#f4eee4] outline-none [field-sizing:content] placeholder:text-[#b9aea0]" />
        <button type="submit" aria-label="Отправить" disabled={sending || !text.trim()}
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-[#d6a15f] transition-transform duration-150 ease-out active:scale-[0.94] disabled:opacity-40">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M4 4.5 20.5 12 4 19.5l2.8-7.5L4 4.5Z" /><path d="M6.8 12H13" strokeLinecap="round" /></svg>
        </button>
      </div>
    </form>
  </section>;
}
