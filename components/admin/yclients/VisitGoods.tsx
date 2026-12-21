'use client';

import CatalogSelect from './CatalogSelect';
import { useState } from 'react';
import { inputClass, primaryButtonClass } from '@/components/finance/FinanceShell';
import type { saleStock } from '@/lib/yclientsStock';
import { useWorkbench, type CartItem } from './shared';

export default function VisitGoods({ onAdd }: { onAdd: (item: CartItem) => void }) {
  const [good, setGood] = useState(0);
  const [storage, setStorage] = useState(0);
  const response = useWorkbench<Awaited<ReturnType<typeof saleStock>>>({ view: 'saleStock' });
  const catalog = 'data' in response ? response.data : null;
  const part = catalog?.goods.find((item) => item.id === good);
  const stock = part?.amounts.find((row) => Number(row.storage_id) === storage)?.amount;
  return <form className="grid gap-2 border-t border-white/15 pt-3" onSubmit={(event) => {
    event.preventDefault();
    if (!part || !storage) return;
    const form = new FormData(event.currentTarget);
    const quantity = Number(form.get('quantity')) || 1;
    const serial = String(form.get('serial') ?? '').trim();
    onAdd({ kind: 'good', title: part.title, quantity, price: part.price,
      payload: { goodId: part.id, storage, quantity, ...(serial ? { serial } : {}) } });
    setGood(0);
  }}>
    {'error' in response && <p role="alert">{response.error}</p>}
    {'loading' in response && response.loading && <p role="status">Загрузка товаров…</p>}
    <CatalogSelect items={catalog?.goods ?? []} value={good} onChange={setGood} label="Товар" />
    {part && <div className="flex flex-wrap items-end gap-2">
      <p>{part.title}</p>
      <label className="grid gap-1">Склад
        <select aria-label="Склад" className={inputClass} value={storage} onChange={(event) => setStorage(Number(event.target.value))}>
          <option value={0}>Выберите склад</option>
          {catalog?.storages.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      <p>Остаток · {stock ?? '—'}</p>
      <label className="grid gap-1">Количество<input className={inputClass} type="number" name="quantity" min="1" max={part.serial ? 1 : 1000} defaultValue="1" required /></label>
      {part.serial && <label className="grid gap-1">Серийный номер<input className={inputClass} name="serial" required maxLength={120} /></label>}
      <button className={primaryButtonClass} disabled={!storage}>Добавить в список</button>
    </div>}
  </form>;
}
