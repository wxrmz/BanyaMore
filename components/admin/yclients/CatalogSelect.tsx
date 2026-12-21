import { inputClass } from '@/components/finance/FinanceShell';
import { useState } from 'react';
import { catalogMatches } from './shared';

export default function CatalogSelect({ items, value, onChange, label, search = 'Поиск по названию' }: {
  items: { id: number; title: string }[]; value: number; onChange: (id: number) => void; label: string; search?: string;
}) {
  const [query, setQuery] = useState('');
  const matches = catalogMatches(items, query);
  return <>
    <label className="grid gap-1">{search}<input type="search" className={inputClass} value={query}
      onChange={e => {
        setQuery(e.target.value);
        const found = catalogMatches(items, e.target.value);
        if (!found.some(item => item.id === value)) onChange(e.target.value.trim() ? found[0]?.id ?? 0 : 0);
      }} /></label>
    <label className="grid gap-1">{label}<select required value={value || ''} className={inputClass} onChange={e => onChange(Number(e.target.value))}>
      <option value="">{query && !matches.length ? 'Совпадений нет' : 'Выберите позицию'}</option>
      {matches.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select></label>
  </>;
}
