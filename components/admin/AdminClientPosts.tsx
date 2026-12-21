'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import ClientPostCard from '@/components/client/ClientPostCard';
import type { ClientPost, PostStatus, PostType } from '@/lib/clientContent';
import {
  adminApi,
  cardClass,
  dangerButton,
  eyebrowClass,
  formatDateTime,
  inputClass,
  labelClass,
  primaryButton,
  secondaryButton,
  textareaClass,
  uploadImage,
} from '@/components/admin/adminClientShared';

type Draft = Omit<ClientPost, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };

const TYPE_NAMES: Record<PostType, string> = { event: 'Мероприятие', news: 'Новость', offer: 'Спецпредложение' };
const STATUS_NAMES: Record<PostStatus, string> = { draft: 'Черновик', published: 'Опубликовано', hidden: 'Скрыто', archived: 'В архиве' };
const emptyDraft = (): Draft => ({ type: 'event', status: 'draft', title: '', body: '' });
const fields = ({ id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...rest }: Draft & { createdAt?: string; updatedAt?: string }) => rest;

function PostEditor({ initial, onSaved, onCancel }: { initial: Draft; onSaved: () => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const setText = (key: 'eventStart' | 'eventEnd' | 'price' | 'conditions' | 'ctaUrl' | 'publishAt' | 'visibleUntil', value: string) => set(key, value || undefined);

  async function handleImage(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMessage('');
    try {
      set('image', await uploadImage(file));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось загрузить.');
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const body = JSON.stringify(fields(draft));
      if (draft.id) await adminApi(`/api/admin/client-app/posts/${draft.id}`, { method: 'PATCH', body });
      else await adminApi('/api/admin/client-app/posts', { method: 'POST', body });
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось сохранить.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <form onSubmit={submit} className={cardClass}>
        <p className={eyebrowClass}>{draft.id ? 'Редактирование' : 'Новая публикация'}</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={labelClass}>Тип</span>
            <select value={draft.type} onChange={(event) => set('type', event.target.value as PostType)} className={inputClass}>
              {Object.entries(TYPE_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>Статус</span>
            <select value={draft.status} onChange={(event) => set('status', event.target.value as PostStatus)} className={inputClass}>
              {Object.entries(STATUS_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <label className="mt-4 block">
          <span className={labelClass}>Заголовок</span>
          <input value={draft.title} maxLength={140} onChange={(event) => set('title', event.target.value)} className={inputClass} required />
        </label>
        <label className="mt-4 block">
          <span className={labelClass}>Текст ({draft.body.length}/5000)</span>
          <textarea value={draft.body} maxLength={5000} rows={7} onChange={(event) => set('body', event.target.value)} className={textareaClass} required />
        </label>

        <div className="mt-4">
          <span className={labelClass}>Фото или афиша (JPEG, PNG, WebP до 5 МБ)</span>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <label className={`${secondaryButton} cursor-pointer`}>
              {draft.image ? 'Заменить' : 'Загрузить'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { void handleImage(event.target.files?.[0]); event.target.value = ''; }} />
            </label>
            {draft.image ? <button type="button" className={dangerButton} onClick={() => set('image', undefined)}>Убрать фото</button> : null}
          </div>
        </div>

        {draft.type === 'event' ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Начало</span>
              <input type="datetime-local" value={draft.eventStart ?? ''} onChange={(event) => setText('eventStart', event.target.value)} className={inputClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Окончание</span>
              <input type="datetime-local" value={draft.eventEnd ?? ''} onChange={(event) => setText('eventEnd', event.target.value)} className={inputClass} />
            </label>
          </div>
        ) : null}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={labelClass}>Стоимость (если есть)</span>
            <input value={draft.price ?? ''} maxLength={100} placeholder="например, 2 500 ₽ с человека" onChange={(event) => setText('price', event.target.value)} className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Ссылка кнопки</span>
            <input value={draft.ctaUrl ?? ''} maxLength={500} placeholder="https://… или /app#windows" onChange={(event) => setText('ctaUrl', event.target.value)} className={inputClass} />
          </label>
        </div>
        <label className="mt-4 block">
          <span className={labelClass}>Условия участия</span>
          <textarea value={draft.conditions ?? ''} maxLength={1000} rows={3} onChange={(event) => setText('conditions', event.target.value)} className={textareaClass} />
        </label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={labelClass}>Опубликовать с</span>
            <input type="datetime-local" value={draft.publishAt ?? ''} onChange={(event) => setText('publishAt', event.target.value)} className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Актуально до</span>
            <input type="datetime-local" value={draft.visibleUntil ?? ''} onChange={(event) => setText('visibleUntil', event.target.value)} className={inputClass} />
          </label>
        </div>
        <p className="mt-2 text-sm text-[#b9aea0]">При первой публикации подписчики выбранной категории получат уведомление. Время — владивостокское. Пусто — сразу и бессрочно. Мероприятие само скрывается после окончания.</p>

        <p aria-live="polite" className="mt-3 min-h-[20px] text-sm font-semibold text-[#f0b45e]">{message}</p>
        <div className="mt-2 flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className={primaryButton}>Сохранить</button>
          <button type="button" disabled={busy} className={secondaryButton} onClick={onCancel}>Отмена</button>
        </div>
      </form>

      <div>
        <p className={eyebrowClass}>Так увидит гость</p>
        <div className="mt-3 rounded-2xl bg-[#080706] p-3">
          <ClientPostCard post={{ ...draft, id: draft.id ?? 'preview', title: draft.title || 'Заголовок', body: draft.body || 'Текст публикации' }} />
        </div>
      </div>
    </div>
  );
}

export default function AdminClientPosts() {
  const [posts, setPosts] = useState<ClientPost[] | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [filter, setFilter] = useState<'active' | 'archived'>('active');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      setPosts((await adminApi<{ posts: ClientPost[] }>('/api/admin/client-app/posts')).posts);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось загрузить.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function setStatus(post: ClientPost, status: PostStatus) {
    setMessage('');
    try {
      await adminApi(`/api/admin/client-app/posts/${post.id}`, { method: 'PATCH', body: JSON.stringify({ ...fields(post), status }) });
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось сохранить.');
    }
  }

  async function remove(post: ClientPost) {
    if (!window.confirm(`Удалить «${post.title}» навсегда? Это нельзя отменить. Чтобы просто убрать из приложения, используйте «В архив».`)) return;
    try {
      await adminApi(`/api/admin/client-app/posts/${post.id}`, { method: 'DELETE' });
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось удалить.');
    }
  }

  if (editing) return <PostEditor initial={editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />;

  const visible = (posts ?? []).filter((post) => (filter === 'archived') === (post.status === 'archived'));
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={primaryButton} onClick={() => setEditing(emptyDraft())}>Новая публикация</button>
        <button type="button" className={secondaryButton} aria-pressed={filter === 'active'} onClick={() => setFilter('active')}>Текущие</button>
        <button type="button" className={secondaryButton} aria-pressed={filter === 'archived'} onClick={() => setFilter('archived')}>Архив</button>
      </div>
      {message ? <p className="text-sm font-semibold text-[#f0b45e]">{message}</p> : null}
      {posts === null ? <p className="text-[#b9aea0]">Загрузка…</p> : visible.length === 0 ? <p className="text-[#b9aea0]">Публикаций нет.</p> : (
        <ul className="grid gap-3">
          {visible.map((post) => (
            <li key={post.id} className={cardClass}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#d6a15f]">{TYPE_NAMES[post.type]} · {STATUS_NAMES[post.status]}</p>
                  <p className="mt-1 break-words text-lg font-extrabold">{post.title}</p>
                  <p className="mt-1 text-sm text-[#b9aea0]">
                    {post.publishAt ? `с ${post.publishAt.replace('T', ' ')}` : 'сразу'}
                    {post.visibleUntil ? ` · до ${post.visibleUntil.replace('T', ' ')}` : ''}
                    {' · изменено '}{formatDateTime(post.updatedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={secondaryButton} onClick={() => setEditing(post)}>Изменить</button>
                  {post.status !== 'published' ? <button type="button" className={secondaryButton} onClick={() => setStatus(post, 'published')}>Опубликовать</button> : null}
                  {post.status === 'published' ? <button type="button" className={secondaryButton} onClick={() => setStatus(post, 'hidden')}>Скрыть</button> : null}
                  {post.status !== 'archived' ? <button type="button" className={secondaryButton} onClick={() => setStatus(post, 'archived')}>В архив</button> : null}
                  <button type="button" className={dangerButton} onClick={() => remove(post)}>Удалить</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
