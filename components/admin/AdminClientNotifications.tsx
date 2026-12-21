'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import type { ClientPost } from '@/lib/clientContent';
import type { ManualNotification } from '@/lib/clientNotifications';
import { BATH_IDS, BATH_NAMES } from '@/lib/freeWindows';
import {
  adminApi,
  cardClass,
  CATEGORY_NAMES,
  dangerButton,
  eyebrowClass,
  formatDateTime,
  inputClass,
  labelClass,
  primaryButton,
  secondaryButton,
  SOURCE_NAMES,
  textareaClass,
  uploadImage,
} from '@/components/admin/adminClientShared';

export type HistoryEntry = {
  id: string;
  at: string;
  category: string;
  title: string;
  body: string;
  sent: number;
  failed: number;
  source: string;
  meta?: Record<string, unknown>;
  clicks: number;
  uniqueClicks?: number;
};

const STATUS_NAMES: Record<ManualNotification['status'], string> = {
  scheduled: 'Запланировано', sending: 'Отправляется', sent: 'Отправлено', cancelled: 'Отменено', failed: 'Ошибка',
};
const AUDIENCES = [
  { value: 'all', label: 'Все подписчики категории' },
  ...BATH_IDS.map((id) => ({ value: `bath:${id}`, label: `Подписчики окон: ${BATH_NAMES[id]}` })),
  { value: 'events', label: 'Подписчики мероприятий' },
  { value: 'news', label: 'Подписчики новостей' },
  { value: 'offers', label: 'Подписчики акций' },
];

export function HistoryTable({ history }: { history: HistoryEntry[] }) {
  if (!history.length) return <p className="text-[#b9aea0]">Отправок пока не было.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="text-xs uppercase tracking-[0.1em] text-[#b9aea0]">
          <tr>
            <th className="py-2 pr-3">Когда</th><th className="py-2 pr-3">Уведомление</th><th className="py-2 pr-3">Категория</th>
            <th className="py-2 pr-3">Как</th><th className="py-2 pr-3 text-right">Получателей</th><th className="py-2 pr-3 text-right">Доставлено</th>
            <th className="py-2 pr-3 text-right">Ошибки</th><th className="py-2 text-right">Переходы</th>
          </tr>
        </thead>
        <tbody>
          {history.map((entry) => (
            <tr key={entry.id} className="border-t border-[#d6a15f]/15 align-top">
              <td className="whitespace-nowrap py-2 pr-3">{formatDateTime(entry.at)}</td>
              <td className="py-2 pr-3"><p className="font-bold">{entry.title}</p><p className="text-[#b9aea0]">{entry.body}</p></td>
              <td className="py-2 pr-3">{CATEGORY_NAMES[entry.category] ?? entry.category}</td>
              <td className="py-2 pr-3">{SOURCE_NAMES[entry.source] ?? entry.source}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{Number(entry.meta?.recipients ?? entry.sent + entry.failed)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{entry.sent}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{entry.failed}</td>
              <td className="py-2 text-right tabular-nums">{entry.clicks}{entry.uniqueClicks !== undefined ? ` (${entry.uniqueClicks} уник.)` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminClientNotifications() {
  const [items, setItems] = useState<ManualNotification[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [posts, setPosts] = useState<ClientPost[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [image, setImage] = useState('');
  const [postId, setPostId] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState('events');
  const [audience, setAudience] = useState('all');
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [sendAt, setSendAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const [notifications, content] = await Promise.all([
        adminApi<{ items: ManualNotification[]; history: HistoryEntry[] }>('/api/admin/client-app/notifications'),
        adminApi<{ posts: ClientPost[] }>('/api/admin/client-app/posts'),
      ]);
      setItems(notifications.items);
      setHistory(notifications.history);
      setPosts(content.posts.filter((post) => post.status === 'published'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось загрузить.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (when === 'now' && !window.confirm('Отправить уведомление сейчас?')) return;
    setBusy(true);
    setMessage('');
    try {
      const payload = await adminApi<{ item: ManualNotification }>('/api/admin/client-app/notifications', {
        method: 'POST',
        body: JSON.stringify({
          title,
          body,
          image: image || undefined,
          postId: postId || undefined,
          url: url || undefined,
          category,
          audience,
          sendAt: when === 'later' && sendAt ? `${sendAt}:00+10:00` : undefined,
        }),
      });
      setMessage(payload.item.status === 'scheduled'
        ? 'Уведомление запланировано.'
        : `Отправлено: доставлено ${payload.item.sent ?? 0}, ошибок ${payload.item.failed ?? 0}.`);
      setTitle(''); setBody(''); setImage(''); setPostId(''); setUrl(''); setSendAt('');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось отправить.');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(item: ManualNotification) {
    try {
      await adminApi(`/api/admin/client-app/notifications/${item.id}`, { method: 'DELETE' });
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось отменить.');
    }
  }

  const scheduled = items.filter((item) => item.status === 'scheduled' || item.status === 'sending');
  const finished = items.filter((item) => item.status === 'cancelled' || item.status === 'failed').slice(0, 20);

  return (
    <div className="grid gap-6">
      <form onSubmit={submit} className={cardClass}>
        <p className={eyebrowClass}>Новое уведомление</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={labelClass}>Заголовок ({title.length}/80)</span>
            <input value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} className={inputClass} required />
          </label>
          <label className="block">
            <span className={labelClass}>Категория</span>
            <select value={category} onChange={(event) => { setCategory(event.target.value); if (event.target.value !== 'windows' && audience.startsWith('bath:')) setAudience('all'); }} className={inputClass}>
              {Object.entries(CATEGORY_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <label className="mt-4 block">
          <span className={labelClass}>Текст ({body.length}/300)</span>
          <textarea value={body} maxLength={300} rows={3} onChange={(event) => setBody(event.target.value)} className={textareaClass} required />
        </label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={labelClass}>Аудитория</span>
            <select value={audience} onChange={(event) => setAudience(event.target.value)} className={inputClass}>
              {AUDIENCES.filter((item) => category === 'windows' || !item.value.startsWith('bath:')).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>Прикрепить публикацию</span>
            <select value={postId} onChange={(event) => setPostId(event.target.value)} className={inputClass}>
              <option value="">Без публикации</option>
              {posts.map((post) => <option key={post.id} value={post.id}>{post.title}</option>)}
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>Ссылка в приложении</span>
            <input value={url} maxLength={500} placeholder={postId ? 'к публикации' : '/app'} onChange={(event) => setUrl(event.target.value)} className={inputClass} />
          </label>
          <div>
            <span className={labelClass}>Изображение (Android, Windows)</span>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <label className={`${secondaryButton} cursor-pointer`}>
                {image ? 'Заменить' : 'Загрузить'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    try { setImage(await uploadImage(file)); } catch (error) { setMessage(error instanceof Error ? error.message : 'Не удалось загрузить.'); }
                  }}
                />
              </label>
              {image ? <button type="button" className={dangerButton} onClick={() => setImage('')}>Убрать</button> : null}
            </div>
          </div>
        </div>
        <p className="mt-2 text-sm text-[#b9aea0]">
          Получат только те, кто включил выбранную категорию и дал нужные согласия. iPhone не показывает картинки в уведомлениях.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <label className="inline-flex min-h-[44px] items-center gap-2 font-bold"><input type="radio" checked={when === 'now'} onChange={() => setWhen('now')} className="h-5 w-5 accent-[#d6a15f]" />Отправить сейчас</label>
          <label className="inline-flex min-h-[44px] items-center gap-2 font-bold"><input type="radio" checked={when === 'later'} onChange={() => setWhen('later')} className="h-5 w-5 accent-[#d6a15f]" />Запланировать</label>
          {when === 'later' ? (
            <label className="block">
              <span className={labelClass}>Дата и время (Владивосток)</span>
              <input type="datetime-local" value={sendAt} onChange={(event) => setSendAt(event.target.value)} className={inputClass} required />
            </label>
          ) : null}
        </div>
        <p aria-live="polite" className="mt-3 min-h-[20px] text-sm font-semibold text-[#f0b45e]">{message}</p>
        <button type="submit" disabled={busy} className={`${primaryButton} mt-2`}>{when === 'now' ? 'Отправить' : 'Запланировать'}</button>
      </form>

      <section className={cardClass}>
        <p className={eyebrowClass}>Запланированные</p>
        {scheduled.length === 0 ? <p className="mt-3 text-[#b9aea0]">Нет запланированных уведомлений.</p> : (
          <ul className="mt-3 grid gap-3">
            {scheduled.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-[#d6a15f]/15 pt-3">
                <div className="min-w-0">
                  <p className="font-bold">{item.title}</p>
                  <p className="text-sm text-[#b9aea0]">{formatDateTime(item.sendAt)} · {CATEGORY_NAMES[item.category]} · {STATUS_NAMES[item.status]}</p>
                </div>
                {item.status === 'scheduled' ? <button type="button" className={dangerButton} onClick={() => cancel(item)}>Отменить</button> : null}
              </li>
            ))}
          </ul>
        )}
        {finished.length ? (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-bold text-[#b9aea0]">Отменённые и неудачные</summary>
            <ul className="mt-2 grid gap-1 text-sm text-[#b9aea0]">
              {finished.map((item) => <li key={item.id}>{formatDateTime(item.sendAt ?? item.createdAt)} · {item.title} · {STATUS_NAMES[item.status]}{item.error ? ` (${item.error})` : ''}</li>)}
            </ul>
          </details>
        ) : null}
      </section>

      <section className={cardClass}>
        <div className="flex items-center justify-between gap-3">
          <p className={eyebrowClass}>История отправок</p>
          <button type="button" className={secondaryButton} onClick={() => void load()}>Обновить</button>
        </div>
        <div className="mt-3"><HistoryTable history={history} /></div>
      </section>
    </div>
  );
}
