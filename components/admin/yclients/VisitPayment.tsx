'use client';

import { useState } from 'react';
import { buttonClass, formatMoney, inputClass, primaryButtonClass } from '@/components/finance/FinanceShell';
import type { visitPaymentView } from '@/lib/yclientsPayments';
import { useWorkbench, type Mutation } from './shared';

export default function VisitPayment({ id, mutate, mode }: { mode: string; id: number; mutate: Mutation }) {
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [query, setQuery] = useState({ phone: '', number: '' });
  const [selected, setSelected] = useState('');
  const data = useWorkbench<Awaited<ReturnType<typeof visitPaymentView>>>({ view: 'payment', id: String(id), ...query }, revision);
  if ('loading' in data && data.loading) return <p role="status">Загрузка счёта…</p>;
  if (!('data' in data) || !data.data) return <p role="alert">{'error' in data ? data.error : 'Счёт недоступен.'}</p>;
  const payment = data.data;
  const accounts = payment.methods.filter((item) => item.slug === 'account' && item.allowed);
  const other = payment.methods.filter((item) => item.slug !== 'account' && item.slug !== 'loyalty_program' && item.slug !== 'loyalty_certificate');
  const codes = payment.found.map((item) => ({ ...item, slug: 'loyalty_certificate', available: item.balance, allowed: true }));
  const existingCertificates = payment.methods.filter((item) => item.slug === 'loyalty_certificate' && !codes.some((row) => row.id === item.id));
  const memberships = other.filter((item) => item.slug === 'loyalty_abonement');
  const methods = [...accounts, ...other.filter((item) => item.slug !== 'loyalty_abonement'), ...codes, ...existingCertificates];
  const choice = methods.find((item) => `${item.slug}:${item.id}` === selected);
  const limit = choice ? Math.min(payment.balance, choice.available) : 0;
  const submit = async (input: Record<string, unknown>) => {
    if (pending) return;
    setPending(true);
    try { await mutate({ ...input, id, version: payment.version }); }
    catch {}
    finally { setPending(false); setRevision((value) => value + 1); }
  };
  return <div className="grid gap-3 border-t border-white/15 pt-3">
    <h4 className="font-bold">Оплаты и лояльность</h4>
    <p className="font-bold">Остаток к оплате · {formatMoney(payment.balance)} ₽</p>
    <ul>{[...payment.payments, ...payment.loyalty].map((item, index) => <li key={`${item.id}-${index}`}>{item.title} · {formatMoney(item.amount)} ₽</li>)}</ul>
    {memberships.length > 0 && <p>Доступные абонементы · {memberships.map((item) => item.title).join(', ')}</p>}
    {payment.closed && <p>Визит со статусом «Не пришёл» закрыт для оплаты.</p>}
    {mode === 'promo' && <div className="grid gap-2">
      {payment.promos.map((promo, index) => <div className="flex flex-wrap items-center gap-2" key={index}><span>{promo.title}</span>
        {promo.cardId && promo.id && <button type="button" className={buttonClass} disabled={pending || payment.closed} onClick={() => {
          if (window.confirm('Отменить скидку КПП?')) void submit({ action: 'cancelPromo', method: 'loyalty_program', methodId: promo.id, cardId: promo.cardId });
        }}>Отменить акцию</button>}</div>)}
      {!payment.promos.length && (payment.kpp.length ? <ul className="grid gap-2">{payment.kpp.map((promo) => <li key={promo.typeId} className="flex flex-wrap items-center justify-between gap-2">
        <span>{promo.title}{promo.owned ? ' · есть у клиента' : ''}</span>
        {promo.owned
          ? <button type="button" className={buttonClass} disabled={pending || payment.closed} onClick={() => {
            if (window.confirm(`Применить к записи акцию «${promo.title}»?`)) void submit({ action: 'grantPromo', typeId: promo.typeId });
          }}>Применить к записи</button>
          : <button type="button" className={buttonClass} disabled={pending || payment.closed} onClick={() => {
            if (window.confirm(`Добавить клиенту акцию «${promo.title}»?`)) void submit({ action: 'issueCard', typeId: promo.typeId });
          }}>Добавить клиенту</button>}
      </li>)}</ul> : <p>Нет доступных акций КПП.</p>)}
    </div>}
    {mode === 'payments' && <>
    <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      setQuery({ phone: String(form.get('phone') ?? ''), number: String(form.get('number') ?? '') });
    }}>
      <label className="grid gap-1">Телефон покупателя<input type="tel" className={inputClass} name="phone" defaultValue={query.phone} /></label>
      <label className="grid gap-1">Номер сертификата<input className={inputClass} name="number" defaultValue={query.number} /></label>
      <button className={buttonClass}>Найти сертификат</button>
    </form>
    <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      if (choice?.allowed && limit > 0) void submit({ action: 'pay', method: choice.slug, methodId: choice.id,
        amount: form.get('amount'), phone: query.phone, number: 'number' in choice ? choice.number : query.number });
    }}>
      <label className="grid gap-1">Способ оплаты<select value={selected} className={inputClass} onChange={(e) => setSelected(e.target.value)}>
        <option value="">Выберите способ</option>
        {methods.map((item) => <option value={`${item.slug}:${item.id}`} key={`${item.slug}:${item.id}`}>
          {item.title}{'number' in item ? ` № ${item.number}` : ''}
        </option>)}
      </select></label>
      <label key={selected} className="grid gap-1">Сумма, ₽
        <input type="number" name="amount" className={inputClass} step=".01" min=".01" max={limit || undefined} defaultValue={limit || undefined} required />
      </label>
      <button className={primaryButtonClass} disabled={pending || payment.closed || !choice?.allowed || !limit}>Провести оплату</button>
    </form></>}
  </div>;
}
