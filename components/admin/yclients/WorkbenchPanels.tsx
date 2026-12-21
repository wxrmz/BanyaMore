'use client';

import { useState } from 'react';
import { buttonClass, formatMoney, inputClass, primaryButtonClass } from '@/components/finance/FinanceShell';
import type { customerCard, searchCustomers } from '@/lib/yclientsCustomers';
import type { expensesView } from '@/lib/yclientsExpenses';
import type { MessageTemplate } from '@/lib/adminMessageTemplates';
import { shiftIsoDate } from '@/lib/adminDateRange';
import { copyText, phoneText, mutateWorkbench, panel, statusLabels, timeValue, useWorkbench, vladDateTime, workbench, type Mutation } from './shared';
import type { CustomerTarget } from './Journal';

export function Templates() {
  const [version, setVersion] = useState(0);
  const data = useWorkbench<MessageTemplate[]>({ view: 'templates' }, version);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState<MessageTemplate | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const items = 'data' in data ? data.data ?? [] : [];
  const chosen = items.find((item) => item.id === selected);
  return <section className={panel}>
    <h2 className="mb-2 font-extrabold">Шаблоны сообщений</h2>
    <label className="grid gap-1">Шаблон
      <select aria-label="Шаблон" className={inputClass} value={selected} onChange={(event) => { setSelected(event.target.value); setDraft(null); setMessage(''); }}>
        <option value="">Выберите шаблон</option>
        {items.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}
      </select>
    </label>
    {chosen && !draft && <>
      <p className="my-2 whitespace-pre-wrap break-words">{chosen.text}</p>
      <button className={buttonClass} onClick={() => void copyText(chosen.text).then((ok) => setMessage(ok ? 'Текст скопирован.' : 'Выделите текст и скопируйте вручную.'))}>Копировать текст</button>{' '}
      <button className={buttonClass} onClick={() => setDraft(chosen)}>Изменить</button>
    </>}
    {!draft && <button className={`${buttonClass} mt-2`} onClick={() => setDraft({ id: '', title: '', text: '' })}>Новый шаблон</button>}
    {draft && <form className="mt-2 grid gap-2" onSubmit={async (e) => {
      e.preventDefault();
      if (pending) return;
      setPending(true);
      try {
        const saved = await mutateWorkbench<MessageTemplate>({ ...draft, action: 'template' });
        setSelected(saved.id);
        setVersion((value) => value + 1);
        setDraft(null);
        setMessage('Шаблон сохранён.');
      } catch (error) { setMessage(error instanceof Error ? error.message : 'Не удалось сохранить шаблон.'); }
      finally { setPending(false); }
    }}>
      <label className="grid gap-1">Название<input className={inputClass} value={draft.title} maxLength={100} required onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
      <label className="grid gap-1">Текст<textarea aria-label="Текст" className="min-h-24 rounded bg-[#0f0c09] p-2 text-base" value={draft.text} maxLength={5000} required onChange={(e) => setDraft({ ...draft, text: e.target.value })} /></label>
      <div className="flex flex-wrap gap-2"><button className={primaryButtonClass} disabled={pending}>Сохранить</button>
        <button type="button" className={buttonClass} disabled={pending} onClick={() => setDraft(null)}>Отмена</button></div>
    </form>}
    {message && <p className="mt-2" role="status">{message}</p>}
    {'error' in data && <p role="alert">{data.error}</p>}
  </section>;
}

export function ExpensesPanel({ today, update, mutate }: { today: string; update: number; mutate: Mutation }) {
  const [revision, refresh] = useState(0);
  const result = useWorkbench<Awaited<ReturnType<typeof expensesView>>>({ view: 'expenses' }, update + revision);
  const [pending, setPending] = useState(false);
  if ('error' in result && result.error) return <p role="alert">{result.error}</p>;
  if (!('data' in result) || !result.data) return <p role="status">Загрузка расходов…</p>;
  const { articles, accounts, history } = result.data;
  const save: Mutation = async (value) => {
    if (pending) return;
    setPending(true);
    try { await mutate(value); } catch {}
    finally { setPending(false); }
  };
  return <section className={`${panel} grid gap-4`}>
    <h2 className="sr-only">Ввод расходов</h2>
    <form className="grid gap-3" onSubmit={(e) => {
      e.preventDefault();
      void save({ action: 'addExpense', ...Object.fromEntries(new FormData(e.currentTarget)) });
    }}>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1">Дата<input name="date" type="date" defaultValue={today} min={shiftIsoDate(today, -1)} max={today} required className={inputClass} /></label>
        <label className="grid gap-1">Время (Владивосток)<input name="time" type="time" defaultValue={timeValue(Date.now())} required className={inputClass} /></label>
        <label className="grid gap-1">Статья платежа<select className={inputClass} name="article" required defaultValue=""><option value="" disabled>Выберите статью</option>{articles.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label className="grid gap-1">Касса<select className={inputClass} name="account" required defaultValue=""><option value="" disabled>Выберите кассу</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label className="grid gap-1 sm:col-span-2">Сумма, ₽<input type="text" inputMode="decimal" placeholder="0,00" name="amount" pattern="[0-9]+([.,][0-9]{1,2})?" required className={inputClass} /></label>
      </div>
      <label className="grid gap-1">На что потратили<textarea rows={4} name="comment" maxLength={1000} className="rounded bg-[#0f0c09] p-2 text-base" /></label>
      <button className={primaryButtonClass + ' justify-self-start'} disabled={pending || !articles.length || !accounts.length}>Сохранить расход</button>
    </form>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Расходы за сегодня и вчера</h3>
      <button className={buttonClass} disabled={result.loading || pending} onClick={() => refresh(v => v + 1)}>Обновить расходы</button></div>
    <p className="text-sm text-[#cbbfac]">Остаток — выручка кассы за весь день за вычетом расходов до этой строки включительно. Даты по Владивостоку.</p>
    {!history.length ? <p>Расходов нет.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[580px] text-left text-sm">
      <thead><tr>{['Время', 'Статья', 'Касса', 'Сумма', 'Остаток', 'Комментарий', 'Действие'].map((label) => <th scope="col" className="p-2" key={label}>{label}</th>)}</tr></thead>
      <tbody>{history.map((item) => <tr key={item.id} className="border-t border-white/15">
        <td className="p-2">{vladDateTime(item.date)}</td><td className="p-2">{item.article}</td><td className="p-2">{item.account}</td>
        <td className="p-2">{formatMoney(item.amount)} ₽</td><td className="p-2">{item.cashLeft == null ? '—' : `${formatMoney(item.cashLeft)} ₽`}</td><td className="break-words p-2">{item.comment}</td>
        <td className="p-2">{item.deleteCandidate && <button className={buttonClass} disabled={pending} onClick={() => {
          if (window.confirm(`Удалить расход «${item.article}» на ${formatMoney(-item.amount)} ₽?`)) {
            void save({ action: 'deleteExpense', id: item.id, version: item.version });
          }
        }}>Удалить</button>}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}

type Customer = Awaited<ReturnType<typeof customerCard>>;

function BookingRestriction({ client }: { client: Customer }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const phone = phoneText(client.phone);
  const canCopyPhone = /^\+?[\d\s()-]+$/.test(phone) && phone.replace(/\D/g, '').length >= 10;
  return <div>
    <button type="button" className={buttonClass} aria-expanded={open}
      onClick={() => { setOpen(!open); setMessage(''); }}>
      Запретить или разрешить онлайн-запись
    </button>
    {open && <div className="mt-2 grid gap-3 rounded-lg border border-[#d6a15f]/30 p-3">
      <p>Ограничение меняется в YCLIENTS. Откройте «Клиенты» → «Клиентская база» и найдите гостя
        {canCopyPhone ? <> по телефону <strong>{phone}</strong></> : <> по имени <strong>{client.label}</strong></>}. Сверьте карточку гостя № {client.id}.</p>
      <p>В карточке поставьте галочку запрета онлайн-записи или снимите её, чтобы снова разрешить запись. Нажмите «Сохранить».</p>
      <div className="flex flex-wrap gap-2">
        {canCopyPhone && <button type="button" className={buttonClass} onClick={async () => {
          setMessage(await copyText(phone) ? 'Телефон скопирован.' : 'Скопируйте телефон вручную.');
        }}>Скопировать телефон</button>}
        <a className={primaryButtonClass} href="https://www.yclients.ru/signin" target="_blank" rel="noopener noreferrer">Открыть YCLIENTS ↗</a>
      </div>
      <p role="status">{message}</p>
    </div>}
  </div>;
}

export function ClientsPanel({ target, update: parentUpdate, mutate }: { target: CustomerTarget | null; update: number; mutate: Mutation }) {
  const [revision, refresh] = useState(0);
  const [history, showHistory] = useState(false);
  const update = parentUpdate + revision;
  const [query, setQuery] = useState(target?.phone ?? '');
  const [id, setId] = useState(target?.id ?? 0);
  const [extra, setExtra] = useState<{ id: number; update: number; visits: Customer['visits']; page: number; more: boolean } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const search = useWorkbench<Awaited<ReturnType<typeof searchCustomers>>>(query.length >= 2 ? { view: 'customers', q: query } : null, 0, 300);
  const selected = useWorkbench<Customer>(id ? { view: 'customer', id: String(id) } : null, update);
  const client = 'data' in selected ? selected.data : undefined;
  const loaded = extra?.id === id && extra.update === update ? extra : null;
  return <section className={`${panel} grid gap-3`}>
    {id ? <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-bold">{client?.label ?? 'Карточка клиента'}</h2>
      <button className={buttonClass} onClick={() => {setId(0); showHistory(false); setExtra(null);}}>К результатам поиска</button>
    </header> : <>
    <h2 className="font-extrabold">Клиентская база</h2>
    <label className="grid gap-1">Поиск по телефону или ФИО<input className={inputClass} type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    {'error' in search && <p role="alert">{search.error}</p>}
    {'data' in search && <ul className="flex flex-wrap gap-2">{search.data?.map((item) => <li key={item.id}>
      <button className={buttonClass} onClick={() => { setId(item.id); setExtra(null); setError(''); }}>{item.label} · {phoneText(item.phone)}</button>
    </li>)}</ul>}
    </>}
    {'loading' in selected && selected.loading && <p role="status">Загрузка карточки…</p>}
    {'error' in selected && <p role="alert">{selected.error}</p>}
    {client && <section className="space-y-2">
      <h3 className="text-lg font-bold">Контакты и данные клиента</h3>
      <div className="grid gap-1 break-words sm:grid-cols-2">
        <p>Телефон · {phoneText(client.phone) || '—'}</p><p>Электронная почта · {client.email || '—'}</p>
        <p>Визитов · {client.visitsCount ?? '—'}</p><p>Оплаты за всё время · {client.paid == null ? '—' : formatMoney(client.paid) + ' ₽'}</p>
        <p>Баланс · {client.balance == null ? '—' : formatMoney(client.balance) + ' ₽'}</p>
        {client.discount != null && <p>Скидка · {client.discount}%</p>}
        {client.birthDate && <p>Дата рождения · {client.birthDate}</p>}
      <p>Обработка персональных данных · {client.agreements.personal == null ? '—' : client.agreements.personal ? 'согласие есть' : 'согласия нет'}</p>
      <p>Рекламная рассылка · {client.agreements.newsletter == null ? '—' : client.agreements.newsletter ? 'согласие есть' : 'согласия нет'}</p>
      </div>
      <h3 className="border-t border-white/15 pt-3 text-lg font-bold">Категории клиента</h3>
      <p>Категории · {client.categories?.map((item) => item.title).filter(Boolean).join(', ') || '—'}</p>
      {!client.mayEditCategories && <p className="text-sm text-[#cbbfac]">Для изменения категорий нужно право редактирования клиентов в YCLIENTS.</p>}
      {client.categoryChoices.length > 0 && <form className="grid gap-2" key={`${id}-${update}-${client.categories?.map(c => c.id).join()}`} onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const categories = new FormData(event.currentTarget).getAll('category');
        setBusy(true);
        try { await mutate({ action: 'clientCategories', id, categories, previous: (client.categories ?? []).map((item) => Number(item.id)).sort((a, b) => a - b).join(',') }); }
        catch {} finally { setBusy(false); }
      }}><fieldset disabled={!client.mayEditCategories || busy} className="flex flex-wrap gap-2"><legend>Выберите категории клиента</legend>
        {client.categoryChoices.map((choice) => <label className="flex items-center gap-1" key={choice.id}>
          <input name="category" type="checkbox" value={choice.id} defaultChecked={client.categories?.some((item) => Number(item.id) === Number(choice.id))} />{choice.title}</label>)}
      </fieldset>{client.mayEditCategories && <button type="submit" className={buttonClass} disabled={busy}>Сохранить категории</button>}</form>}
      <button className={buttonClass} disabled={selected.loading || busy} onClick={() => refresh(v => v + 1)}>Обновить карточку</button>
      <h3 className="border-t border-white/15 pt-3 text-lg font-bold">Онлайн-бронирование</h3>
      <p>Ограничение онлайн-записи меняется в карточке клиента в YCLIENTS.</p>
      <BookingRestriction key={client.id} client={client} />
      <h3 className="border-t border-white/15 pt-3 text-lg font-bold">История посещений и покупок</h3>
      <button className={buttonClass} onClick={() => showHistory(!history)}>{history ? 'Скрыть историю' : 'Показать историю'}</button>
      {history && <>
      {!client.visits.length && <p>Посещений нет.</p>}
      <ul>{[...client.visits, ...(loaded?.visits ?? [])].map((visit) => <li key={visit.id} className="border-b border-white/15 py-2">
        {vladDateTime(visit.date ?? '')} · {visit.staff} · {statusLabels[visit.status]?.title}
        <p>{visit.services?.join(', ')}{visit.paid !== undefined ? ` · оплачено ${formatMoney(visit.paid / 100)} ₽` : ''}</p>{visit.goods?.length ? <p>{visit.goods.map((item) => `${item.title} × ${item.quantity}`).join(', ')}</p> : null}
      </li>)}</ul>
      {(loaded?.more ?? client.more) && <button className={buttonClass} disabled={busy} onClick={async () => {
        setBusy(true);
        setError('');
        const page = (loaded?.page ?? 1) + 1;
        try {
          const result = await workbench<Customer>({ view: 'customer', id: String(id), page: String(page) });
          const visits = new Map((loaded?.visits ?? []).map((visit) => [visit.id, visit]));
          const initial = new Set(client.visits.map((visit) => visit.id));
          result.visits.forEach((visit) => { if (!initial.has(visit.id)) visits.set(visit.id, visit); });
          setExtra({ id, update, page, visits: [...visits.values()], more: result.more });
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось загрузить визиты.'); }
        finally { setBusy(false); }
      }}>Более ранние визиты</button>}
      {error && <p role="alert">{error}</p>}
      </>}
      <h3 className="border-t border-white/15 pt-3 text-lg font-bold">Заметки</h3>
      <button className={buttonClass} disabled={busy || selected.loading} onClick={() => refresh(v => v + 1)}>Обновить заметки</button>
      {client.comment && <p className="whitespace-pre-wrap break-words">{client.comment}</p>}
      {!!client.notes.length && <ul className="grid gap-1">{client.notes.map((note) => <li key={note.id} className="whitespace-pre-wrap break-words">{vladDateTime(note.date ?? '')} · {note.text}</li>)}</ul>}
      {client.mayAddNote && <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const form = event.currentTarget;
        const note = new FormData(form).get('note');
        setBusy(true);
        try { await mutate({ action: 'clientNote', id, note, previous: client.comment ?? '' }); form.reset(); }
        catch {}
        finally { setBusy(false); }
      }}>
        <label className="grid flex-1 gap-1">Заметка<input name="note" maxLength={1000} required className={inputClass} /></label>
        <button className={buttonClass} disabled={busy}>Добавить заметку</button>
      </form>}
    </section>}
  </section>;
}
