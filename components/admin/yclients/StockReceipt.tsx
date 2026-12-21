'use client';

import CatalogSelect from './CatalogSelect';
import { useState } from 'react';
import { buttonClass, formatMoney, inputClass, primaryButtonClass } from '@/components/finance/FinanceShell';
import { shiftIsoDate } from '@/lib/adminDateRange';
import type { stockView } from '@/lib/yclientsStock';
import { panel, timeValue, useWorkbench, vladDateTime, type Mutation } from './shared';

const freshId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, '0')).join('').padEnd(36, '0');
type Row = { id: number; key: string; quantity: string; price: string };

const blank = (): Row => ({ key: freshId(), id: 0, quantity: '1', price: '' });

export default function StockReceipt({ today, update, mutate }: { today: string; update: number; mutate: Mutation }) {
  const [version, setVersion] = useState(0);
  const response = useWorkbench<Awaited<ReturnType<typeof stockView>>>({ view: 'stock' }, update + version);
  const [rows, setRows] = useState<Row[]>(() => [blank()]);
  const patch = (key: string, change: Partial<Row>) => setRows(items => items.map(item => item.key === key ? {...item, ...change} : item));
  const [paid, setPaid] = useState(false);
  const [requestId, setRequestId] = useState(freshId);
  const [pending, setPending] = useState(false);
  const data = 'data' in response ? response.data : undefined;
  const save = async (body: Record<string, unknown>, reset?: HTMLFormElement) => {
    if (pending) return;
    setPending(true);
    try {
      await mutate(body);
      if (reset) { reset.reset(); setRows([blank()]); setPaid(false); setRequestId(freshId()); }
    } catch { setVersion((value) => value + 1); }
    finally { setPending(false); }
  };
  if ('error' in response && response.error) return <p role="alert">{response.error}</p>;
  if (!data) return <p role="status">Загрузка склада…</p>;
  const total = rows.reduce((sum, item) => sum + Math.round(Number(item.quantity) * Number(item.price) * 100) / 100, 0);
  return <section className={`${panel} grid gap-4`}>
    <h2 className="font-extrabold">Приход на склад</h2>
    {data.warnings.filter((item) => item.id === 'catalog:2' || item.id === 'catalog:3' || item.id === 'stock:history').map((item) => <p role="status" key={item.id}>{item.source} · {item.message}</p>)}
    <form className="grid gap-3" onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget;
      void save({ ...Object.fromEntries(new FormData(form)), action: 'createReceipt', requestId, items: rows, paid }, form);
    }}>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1">Дата<input type="date" name="date" min={shiftIsoDate(today, -1)} max={today} defaultValue={today} required className={inputClass} /></label>
        <label className="grid gap-1">Время (Владивосток)<input type="time" name="time" defaultValue={timeValue(Date.now())} required className={inputClass} /></label>
        <label className="grid gap-1 sm:col-span-2">Склад<select name="storage" className={inputClass} required defaultValue=""><option value="" disabled>Выберите склад</option>
          {data.storages.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label className="grid gap-1 sm:col-span-2">Сотрудник<select name="staff" className={inputClass} required defaultValue={data.staff.find((item) => item.title === 'Малая баня')?.id ?? ''}>
          <option value="" disabled>Выберите сотрудника</option>{data.staff.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={paid} onChange={e => setPaid(e.target.checked)} />Оплатить из кассы</label>
      {paid && <label className="grid gap-1">Касса для оплаты<select className={inputClass} name="account" required defaultValue=""><option value="" disabled>Выберите кассу</option>
        {data.accounts.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}
      {rows.map(row => <div key={row.key} className="grid min-w-0 gap-3 rounded-lg border border-[#d6a15f]/30 p-3">
        <CatalogSelect search="Поиск в каталоге" label="Товар или расходник" value={row.id}
          items={data.goods.filter(g => !rows.some(r => r.key !== row.key && r.id === g.id))} onChange={id => patch(row.key, {id})} />
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1">Количество<input className={inputClass} type="number" min=".001" step="any" required value={row.quantity} onChange={e => patch(row.key, {quantity:e.target.value})} /></label>
          <label className="grid gap-1">Цена за единицу, ₽<input className={inputClass} type="number" min={paid ? '.01' : '0'} step=".01" required={paid} value={row.price} onChange={e => patch(row.key, {price:e.target.value})} /></label>
        </div>
        {rows.length > 1 && <button type="button" className={buttonClass} onClick={() => setRows(items => items.filter(i => i.key !== row.key))}>Убрать позицию</button>}
      </div>)}
      <button type="button" disabled={rows.length >= 40} className={buttonClass + ' justify-self-start'} onClick={() => setRows([...rows,blank()])}>Добавить позицию</button>
      <label className="grid gap-1">Комментарий к поставке<textarea name="comment" maxLength={600} className="rounded bg-[#0f0c09] p-2 text-base" /></label>
      <strong className="text-[#f6bb71]">{paid ? 'К списанию из кассы' : 'Сумма поставки'} {formatMoney(total)} ₽</strong>
      <button className={primaryButtonClass + ' justify-self-start'} disabled={pending}>{paid ? 'Провести приход и оплату' : 'Провести приход'}</button>
    </form>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Приходы за сегодня и вчера</h3>
      <button className={buttonClass} disabled={pending || response.loading} onClick={() => setVersion(v => v + 1)}>Обновить приходы</button></div>
    {!data.history.length && <p>Приходов за этот период нет.</p>}
    <ul className="grid gap-3">{data.history.map((receipt) => <li key={receipt.key} className="rounded border border-white/15 p-3">
      <h4 className="font-bold">Приход {receipt.number ?? receipt.documentId ?? '· номер не подтверждён'} · {receipt.storage}</h4>
      <p>{vladDateTime(receipt.date)} · {receipt.editable ? receipt.paid ? 'С оплатой' : 'Без оплаты' : 'Документ YCLIENTS'} · {receipt.state === 'confirmed' ? 'Подтверждён' : 'Требуется сверка'}</p>
      <ul>{receipt.rows.map((item) => <li key={item.id} className="my-2 flex flex-wrap items-center gap-2">
        <span>{item.title ?? 'Товар'} × {item.quantity} · остаток {item.stock == null ? '—' : `${item.stock} ${item.unit}`}</span>
        {receipt.editable && receipt.state === 'confirmed' && !receipt.removal && <button className={buttonClass} disabled={pending} onClick={() => {
          if (window.confirm('Удалить позицию из прихода?')) void save({ action: 'deleteReceiptItem', requestId: receipt.key, transaction: item.id });
        }}>Удалить позицию</button>}
      </li>)}</ul>
      {receipt.removal && <button className={buttonClass} disabled={pending} onClick={() => void save({
        action: receipt.removal?.transaction ? 'deleteReceiptItem' : 'deleteReceipt', requestId: receipt.key, transaction: receipt.removal?.transaction,
      })}>Завершить удаление</button>}
      {receipt.state === 'pending' && <button className={buttonClass} disabled={pending} onClick={() =>
        void save({ action: 'createReceipt', requestId: receipt.key })}>Сверить и продолжить</button>}
      {receipt.editable && receipt.state === 'confirmed' && !receipt.removal && <button className={buttonClass} disabled={pending} onClick={() => {
        if (window.confirm('Удалить весь приход?')) void save({ action: 'deleteReceipt', requestId: receipt.key });
      }}>Удалить приход</button>}
    </li>)}</ul>
  </section>;
}
