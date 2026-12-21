'use client';

import CatalogSelect from './CatalogSelect';
import VisitPayment from './VisitPayment';
import VisitGoods from './VisitGoods';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { buttonClass, formatMoney, inputClass, primaryButtonClass } from '@/components/finance/FinanceShell';
import type { JournalCard } from '@/lib/yclientsJournal';
import { shiftIsoDate } from '@/lib/adminDateRange';
import { hasKitchenOrder } from '@/lib/journalBadges';
import { copyText, phoneText, dateValue, intervalLabel, panel, statusLabels, timeValue, useWorkbench, vladDateTime, type BathChoice, type CartItem, type Mutation } from './shared';

type ClientResult = { id: number; label: string; name: string; surname: string; patronymic: string; phone: string; email: string };
type CatalogItem = { id: number; title: string; price: number; kind: string; staffIds?: number[] };
export type CustomerTarget = { id: number; phone: string };

export function JournalDate({ date, setDate, min, label }: { date: string; setDate: (date: string) => void; min?: string; label: string }) {
  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" className={buttonClass} disabled={Boolean(min && date <= min)}
      onClick={() => setDate(shiftIsoDate(date, -1))} aria-label="Предыдущий день">←</button>
    <input className={inputClass} type="date" aria-label={label} value={date} min={min}
      onChange={(event) => { if (event.target.value) setDate(event.target.value); }} />
    <button type="button" className={buttonClass} onClick={() => setDate(shiftIsoDate(date, 1))} aria-label="Следующий день">→</button>
  </div>;
}

type Slot = { bath: string; time: string };
const PREPAY: Record<string, number> = { small: 3000, 'big-1': 3500, 'big-2': 3500 };
const CAFE_COLUMN: BathChoice = { id: 'cafe', title: 'Кафе', staffId: 3922514, tariffs: [] };

function BookingForm({ baths, date, min, mutate, onClose, slot }: { baths: BathChoice[]; date: string; min?: string; mutate: Mutation; onClose: () => void; slot?: Slot }) {
  const [bath, setBath] = useState(baths.find((item) => item.id === slot?.bath) ?? baths[0]);
  const [requestId] = useState(() => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, '0')).join('').padEnd(36, '0'));
  const [query, setQuery] = useState('');
  const [fields, setFields] = useState({ name: '', surname: '', patronymic: '', phone: '', email: '' });
  const [pending, setPending] = useState(false);
  const [selected, setSelected] = useState(false);
  const search = useWorkbench<ClientResult[]>(!selected && query.trim().length >= 2 ? { view: 'customers', q: query } : null, 0, 300);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    try {
      await mutate({ ...values, bath: bath.id, action: 'book', requestId, personalConsent: values.personalConsent === 'on', marketingConsent: values.marketingConsent === 'on' });
      onClose();
    } catch {} finally { setPending(false); }
  };
  return <form className={`${panel} grid gap-3`} onSubmit={submit}>
    <h3 className="font-bold">Новая запись</h3>
    <label className="grid gap-1">Найти клиента по ФИО или телефону
      <input className={inputClass} value={query} onChange={(e) => { setSelected(false); setQuery(e.target.value); }} />
    </label>
    {'error' in search && search.error && <p role="status">{search.error}</p>}
    {'data' in search && search.data?.length ? <ul className="space-y-1">{search.data.map((item) => (
      <li key={item.id}><button type="button" className={buttonClass} onClick={() => {
        setFields({ name: item.name, surname: item.surname, patronymic: item.patronymic, phone: item.phone, email: item.email });
        setQuery(item.label);
        setSelected(true);
      }}>{item.label} · {phoneText(item.phone)}</button></li>
    ))}</ul> : null}
    <div className="grid min-w-0 gap-2 sm:grid-cols-2">
      <label className="grid gap-1">Баня<select value={bath.id} className={inputClass} onChange={(e) => setBath(baths.find((item) => item.id === e.target.value)!)}>{baths.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label>
      <label className="grid gap-1">Тариф<select name="service" key={bath.id} className={inputClass}>{bath.tariffs.map((item) => <option value={item.serviceId} key={item.serviceId}>{item.label}</option>)}</select></label>
      <label className="grid gap-1">Дата<input type="date" name="date" min={min} defaultValue={date} required className={inputClass} /></label>
      <label className="grid gap-1">Начало<input type="time" name="time" defaultValue={slot?.time} required className={inputClass} /></label>
      {([['surname', 'Фамилия'], ['name', 'Имя'], ['patronymic', 'Отчество'], ['phone', 'Телефон'], ['email', 'Электронная почта']] as const).map(([key, title]) => (
        <label className="grid gap-1" key={key}>{title}<input type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'} className={inputClass}
          name={key} value={fields[key]} required={key === 'name' || key === 'phone'} onChange={(e) => setFields({ ...fields, [key]: e.target.value })} /></label>
      ))}
    </div>
    <label className="grid gap-1">Комментарий<textarea name="comment" className="rounded bg-[#0f0c09] p-2 text-base" maxLength={1000} /></label>
    <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" name="personalConsent" />Клиент дал согласие на обработку персональных данных</label>
    <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" name="marketingConsent" />Клиент дал согласие на отправку информационно-рекламной рассылки</label>
    <div className="flex flex-wrap gap-2"><button className={primaryButtonClass} disabled={pending}>{pending ? 'Сохраняем…' : 'Сохранить бронь'}</button>
      <button className={buttonClass} type="button" onClick={onClose} disabled={pending}>Закрыть</button></div>
  </form>;
}

type Dispatch = { status: string; label: string; sentAt: string; delivered: boolean; items: { name: string; qty: number }[] } | null;

function KitchenSend({ id, version, mutate }: { id: number; version: string; mutate: Mutation }) {
  const [sent, setSent] = useState(0);
  const [pending, setPending] = useState(false);
  const state = useWorkbench<Dispatch>({ view: 'kitchenDispatch', id: String(id), version }, sent);
  const order = 'data' in state ? state.data : null;
  return <div className="flex flex-wrap items-center gap-2 rounded border border-[#f6bb71]/40 p-2">
    <button type="button" className={primaryButtonClass} disabled={pending} onClick={async () => {
      setPending(true);
      try { await mutate({ action: 'sendKitchen', id }); } catch {} finally { setPending(false); setSent((value) => value + 1); }
    }}>{pending ? 'Отправляем…' : 'Отправить заказ повару'}</button>
    <span role="status">{order ? (order.delivered ? `Повару отправлено в ${order.sentAt} · ${order.label}` : `Уведомление повару не доставлено (${order.sentAt}) — отправьте ещё раз`) : state.loading ? 'Проверяем отправку…' : 'Повару ещё не отправлено'}</span>
  </div>;
}

function AutoExtend({ record, pending, extend }: { record: JournalCard; pending: boolean; extend: (minutes: 30 | 60, price: number) => void }) {
  const prices = useWorkbench<Record<number, number>>({ view: 'extensionPrices', bath: record.bathId });
  const loaded = 'data' in prices ? prices.data : undefined;
  return <div className="grid gap-2">
    <div className="grid gap-2 min-[420px]:grid-cols-2">
      {([[30, '+30 мин'], [60, '+1 час']] as const).map(([minutes, label]) => {
        const available = record.extensions.includes(minutes);
        const price = loaded?.[minutes];
        return <div key={minutes} className="grid content-start gap-1">
          <button type="button" className={primaryButtonClass} disabled={pending || !available || !price}
            onClick={() => { if (price) extend(minutes, price); }}>{label}{price ? ` · ${formatMoney(price)} ₽` : ''}</button>
          {!available && <span className="text-sm text-[#cbbfac]">нет времени до следующей брони</span>}
        </div>;
      })}
    </div>
    {prices.loading && <p role="status">Загрузка цен…</p>}
    {'error' in prices && prices.error && <p role="alert">{prices.error}</p>}
    <p className="text-sm text-[#cbbfac]">Окончание аренды и уборка сдвинутся, сумма к оплате пересчитается.</p>
  </div>;
}

function RecordCard({ record, mutate, openClient, min, baths, refresh }: { refresh: () => void; baths: BathChoice[]; record: JournalCard; mutate: Mutation; openClient: (client: CustomerTarget) => void; min?: string; }) {
  const bath = baths.find(item => item.id === record.bathId);
  const [revision, setRevision] = useState(0);
  const [section, setSection] = useState('');
  const [pending, setPending] = useState(false);
  const [selected, setSelected] = useState<CatalogItem | null>(null);
  const [copied, setCopied] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const addToCart = (item: CartItem) => { setCart((items) => [...items, item]); setSelected(null); };
  const catalog = useWorkbench<CatalogItem[]>(['service', 'kitchen'].includes(section) ? { view: 'catalog' } : null);
  const canEdit = record.status === 0 || record.status === 2;
  const status = statusLabels[record.status] ?? statusLabels[0];
  const save = async (input: Record<string, unknown>) => {
    if (pending) return;
    setPending(true);
    try {
      await mutate({ ...input, id: record.id, version: record.version });
      setSection(section && section !== 'move' ? 'items' : '');
      setSelected(null);
    } catch {} finally { setPending(false); }
  };
  const switchSection = (value: string) => {
    if (!value && cart.length && !window.confirm('Выбранные позиции не сохранены в YCLIENTS. Закрыть визит без них?')) return;
    if (!value) setCart([]);
    setSection(value); setSelected(null);
  };
  const saveCart = async (kitchenComment?: string) => {
    if (pending || !cart.length) return;
    setPending(true);
    try {
      await mutate({ action: 'saveVisit', id: record.id, version: record.version,
        services: cart.filter((item) => item.kind !== 'good').map((item) => item.payload),
        goods: cart.filter((item) => item.kind === 'good').map((item) => item.payload),
        ...(kitchenComment === undefined ? {} : { kitchenComment }) });
      setCart([]);
      setSection('items');
    } catch {
      refresh(); setRevision((value) => value + 1);
    } finally { setPending(false); }
  };
  const extend = async (minutes: 30 | 60, price: number) => {
    if (pending || !window.confirm(`Продлить аренду на ${minutes === 30 ? '30 минут' : '1 час'} за ${formatMoney(price)} ₽? Аренда закончится в ${timeValue(record.end + minutes * 60_000)}, уборка сдвинется следом.`)) return;
    setPending(true);
    try {
      await mutate({ action: 'autoExtend', minutes, expectedPrice: price, id: record.id, version: record.version });
      setSection('items');
    } catch {
      refresh(); setRevision((value) => value + 1);
    } finally { setPending(false); }
  };
  const shown = 'data' in catalog ? catalog.data?.filter((item) => item.kind === section
    && (section === 'kitchen' || !item.staffIds?.length || (bath && item.staffIds.includes(bath.staffId)))
    ) : [];
  const duration = (m: number) => [Math.floor(m / 60) ? Math.floor(m / 60) + ' ч' : '', m % 60 ? m % 60 + ' мин' : ''].filter(Boolean).join(' ');
  const until = record.end + record.maxExtension * 60000;
  const visit = section && section !== 'move';
  const cafe = record.bathId === CAFE_COLUMN.id;
  const money = <p className="font-bold text-[#cbbfac]"><strong className="text-[#f6bb71]">К оплате {formatMoney(record.balance)} ₽</strong> · Всего {formatMoney(record.total)} ₽</p>;
  return <article className={panel}>
    <header className="yc-card-head flex flex-wrap items-start justify-between gap-3">
      <div className="grid min-w-0 gap-1">
        <h3 className="text-lg font-extrabold">{record.bath}</h3>
        <b>{cafe ? 'Заказ' : 'Аренда'} {vladDateTime(record.start).replace(',', '')} — {dateValue(record.start) === dateValue(record.end) ? timeValue(record.end) : vladDateTime(record.end).replace(',', '')}</b>
        {!cafe && <p className="text-[#cbbfac]">Уборка {intervalLabel(record.end, record.cleanUntil)}</p>}
        {cafe ? null : record.maxExtension > 0 ? <strong className="text-[#9ee2a3]">Можно продлить на {duration(record.maxExtension)} · до {dateValue(until) === dateValue(record.end) ? timeValue(until) : vladDateTime(until)}</strong> : <p>Продление недоступно</p>}
        {money}
        <b>{record.client.name || 'Клиент не указан'}</b>
        {record.client.phone && <div className="flex flex-wrap items-center gap-2"><span className={inputClass + ' flex items-center'}>{phoneText(record.client.phone)}</span>
          <button className={buttonClass} onClick={() => void copyText(phoneText(record.client.phone)).then(setCopied)}>{copied ? 'Номер скопирован' : 'Копировать номер'}</button>
          <a className={buttonClass} href={`tel:${record.client.phone.replace(/[^+\d]/g, '')}`}>Позвонить клиенту</a></div>}
        {!cafe && <p>Аренда {duration(Math.round((record.end - record.start) / 60000))}</p>}
        {[{title:'Услуги', rows:record.services.filter(i => i.kind !== 'rental' && i.kind !== 'kitchen')},
          {title:'Кухня', rows:record.services.filter(i => i.kind === 'kitchen')}, {title:'Товары', rows:record.goods}].map(group =>
          group.rows.length > 0 && <div key={group.title}><b className="text-[#f6bb71]">{group.title}</b>{group.rows.map((i,n) => <p key={n}>{i.title} × {i.quantity}</p>)}</div>)}
        {record.comment && <p className="whitespace-pre-wrap break-words">К записи · {record.comment}</p>}
        {record.clientComment && <p className="whitespace-pre-wrap break-words">Клиент · {record.clientComment}</p>}
        <span className="flex w-fit items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-bold"><i className="h-2 w-2 rounded-full" style={{ background: status.color }} />{status.title}</span>
        <select aria-label="Статус записи" className={inputClass} value={record.status} disabled={pending || record.status === 1}
          aria-describedby={record.status === 1 ? `status-lock-${record.id}` : undefined}
          onChange={e => void save({action:'status',status:Number(e.target.value)})}>
          {[0,2,1,-1].map(n => <option key={n} value={n}>{statusLabels[n].title}</option>)}
        </select>
        {record.status === 1 && <p id={`status-lock-${record.id}`} className="text-sm text-[#cbbfac]">Статус «Пришёл» зафиксирован</p>}
      </div>
      <div className="yc-actions flex flex-wrap justify-end gap-2">
        <button className={buttonClass} disabled={!record.client.id && !record.client.phone} onClick={() => openClient(record.client)}>Карточка клиента</button>
        {!visit && <button className={buttonClass} onClick={() => switchSection('items')}>Открыть визит</button>}
        {record.bathId !== CAFE_COLUMN.id && <button className={buttonClass} onClick={() => switchSection(section === 'move' ? '' : 'move')} disabled={pending || !canEdit}>Перенести запись</button>}
      </div>
    </header>
    {section === 'move' && <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => {
      e.preventDefault();
      void save({ action: 'move', ...Object.fromEntries(new FormData(e.currentTarget)) });
    }}>
      <select className={inputClass} name="bath" aria-label="Баня" defaultValue={record.bathId}>{baths.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}</select>
      <input className={inputClass} type="date" name="date" aria-label="Новая дата" min={min} defaultValue={dateValue(record.start)} required />
      <input className={inputClass} type="time" name="time" aria-label="Новое время" defaultValue={timeValue(record.start)} required />
      <button className={primaryButtonClass} disabled={pending}>Сохранить перенос</button>
    </form>}
    {visit && <section className={panel + ' mt-3 grid gap-3'}>
      <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto text-lg font-bold">Визит</h3>
        {canEdit && !cafe && <button className={primaryButtonClass} disabled={pending} onClick={() => {
          const amount = PREPAY[record.bathId];
          if (amount && window.confirm(`Установить «Подтвердил» и внести предоплату ${amount} ₽ в кассу «Предоплата перевод на карту»?`)) void save({ action: 'autoPrepay' });
        }}>Автопредоплата</button>}
        <button className={buttonClass} onClick={() => {refresh(); setRevision(v => v + 1);}}>Обновить визит</button>
        <button className={buttonClass} onClick={() => switchSection('')}>Закрыть визит</button>
      </div>
      <div className="text-lg">{money}</div>
      {record.status === 1 && <p className="rounded border border-[#fdba74]/50 px-3 py-2 font-bold text-[#fdba74]">Гость пришёл — визит открыт только для просмотра. Заказ кухни ведёт повар в своём кабинете. Оплата, лояльность и автопродление доступны.</p>}
      <div className="flex flex-wrap gap-2">
        {[['items','Состав визита'],...(cafe ? [] : [['replace','Изменить услугу']]),['service','Добавить услугу'],['kitchen','Добавить кухню'],['goods','Добавить товары'],...(cafe ? [] : [['extend','Автопродление']]),['promo','Лояльность'],['payments','Оплата']].map(([key,title]) =>
          <button key={key} aria-pressed={section === key} aria-expanded={key === 'extend' ? section === key : undefined} className={section === key ? primaryButtonClass : buttonClass} disabled={pending || (key !== 'items' && !canEdit && !((key === 'payments' || key === 'extend' || key === 'promo') && record.status === 1))} onClick={() => switchSection(key === 'extend' && section === key ? 'items' : key)}>{title}</button>)}
      </div>
    {section === 'items' && <div className="grid gap-3">
      {[{ name: 'Услуги', items: record.services.filter((item) => item.kind !== 'kitchen') },
        { name: 'Кухня', items: record.services.filter((item) => item.kind === 'kitchen') }, { name: 'Товары', items: record.goods }]
        .map(({ name, items }) => items.length > 0 && <div key={name}>
          <h4 className="font-bold">{name}</h4>
          <ul>{items.map((item, index) => <li key={`${item.id}-${index}`} className="flex flex-wrap items-center gap-2">
            <span>{item.title} × {item.quantity} · {formatMoney(item.total)} ₽</span>
            {canEdit && (!('kind' in item) || item.kind !== 'rental') && <button className={buttonClass} disabled={pending} onClick={() => {
              if (window.confirm(`Удалить «${item.title}» из визита?`)) void save('kind' in item ? { action: 'deleteService', service: item.id } : { action: 'deleteGood', transaction: item.id });
            }}>Убрать</button>}
          </li>)}</ul>
        </div>)}
    </div>}
    {(section === 'items' || section === 'kitchen') && hasKitchenOrder(record) && record.status !== -1 && <KitchenSend id={record.id} version={record.version} mutate={mutate} />}
    {section === 'items' && canEdit && <form key={record.kitchenComment} className="grid gap-2" onSubmit={(event) => {
      event.preventDefault();
      void save({ action: 'kitchenComment', ...Object.fromEntries(new FormData(event.currentTarget)) });
    }}>
      <label className="grid gap-1">Комментарий повару<textarea defaultValue={record.kitchenComment} className="rounded bg-[#0f0c09] p-2 text-base" name="kitchenComment" maxLength={300} /></label>
      <button className={primaryButtonClass} disabled={pending}>Сохранить комментарий</button>
    </form>}
    {['items','promo','payments'].includes(section) && <VisitPayment key={revision + record.version} mode={section} id={record.id} mutate={mutate} />}
    {section === 'replace' && <form className="grid gap-2" onSubmit={(e) => {
      e.preventDefault();
      const service = Number(new FormData(e.currentTarget).get('service'));
      if (service) void save({ action: 'replaceRental', service });
    }}>
      <p>Сейчас · {record.services.find((item) => item.kind === 'rental')?.title ?? 'аренда не найдена'}</p>
      <label className="grid gap-1">Новый тариф<select name="service" className={inputClass} required defaultValue="">
        <option value="" disabled>Выберите тариф</option>
        {bath?.tariffs.filter((item) => !record.services.some((service) => service.id === item.serviceId)).map((item) =>
          <option key={item.serviceId} value={item.serviceId}>Аренда {item.label}</option>)}
      </select></label>
      <p className="text-sm text-[#cbbfac]">Доступность проверяется с учётом уборки. Время окончания, уборка и сумма к оплате пересчитаются.</p>
      <button className={primaryButtonClass + ' justify-self-start'} disabled={pending}>Заменить аренду</button>
    </form>}
    {section === 'extend' && <AutoExtend key={record.version} record={record} pending={pending} extend={(minutes, price) => void extend(minutes, price)} />}
    {section === 'goods' && <VisitGoods key={revision} onAdd={addToCart} />}
    {['service', 'kitchen'].includes(section) && <form className="grid gap-2" onSubmit={(e) => {
      e.preventDefault();
      if (!selected) return;
      const form = new FormData(e.currentTarget);
      const quantity = Number(form.get('quantity')) || 1;
      const price = selected.price || Number(form.get('price')) || 0;
      addToCart({ kind: section === 'kitchen' ? 'kitchen' : 'service', title: selected.title, quantity, price,
        payload: { service: selected.id, quantity, ...(selected.price ? {} : { price: form.get('price') }) } });
      e.currentTarget.reset();
    }}>
      <CatalogSelect key={section} items={shown ?? []} value={selected?.id ?? 0} label="Услуга" onChange={id => setSelected(shown?.find(i => i.id === id) ?? null)} />
      {'error' in catalog && <p role="alert">{catalog.error}</p>}
      {catalog.loading && <p>Загрузка позиций…</p>}
      <label className="grid gap-1">Количество<input className={inputClass} type="number" name="quantity" min={1} max={100} key={section} defaultValue={1} required /></label>
      {selected && !selected.price && <label className="grid gap-1">Цена, ₽<input className={inputClass} type="number" name="price" min="0.01" step="0.01" required /></label>}
      <button className={primaryButtonClass + ' justify-self-start'} disabled={pending || !selected}>Добавить в список</button>
    </form>}
    {cart.length > 0 && <form className="grid gap-2 rounded border border-[#f6bb71]/50 p-3" onSubmit={(event) => {
      event.preventDefault();
      const comment = new FormData(event.currentTarget).get('kitchenComment');
      void saveCart(typeof comment === 'string' ? comment : undefined);
    }}>
      <h4 className="font-bold">Не сохранено в YCLIENTS · {cart.length} поз. · {formatMoney(cart.reduce((sum, item) => sum + item.price * item.quantity, 0))} ₽</h4>
      <ul className="grid gap-1">{cart.map((item, index) => <li key={index} className="flex flex-wrap items-center gap-2">
        <span>{{ service: 'Услуга', kitchen: 'Кухня', good: 'Товар' }[item.kind]} · {item.title} × {item.quantity}{item.price ? ` · ${formatMoney(item.price * item.quantity)} ₽` : ''}</span>
        <button type="button" className={buttonClass} disabled={pending} onClick={() => setCart((items) => items.filter((_, n) => n !== index))}>Убрать</button>
      </li>)}</ul>
      {cart.some((item) => item.kind === 'kitchen') && <label className="grid gap-1">Комментарий повару
        <textarea name="kitchenComment" defaultValue={record.kitchenComment} maxLength={300} className="rounded bg-[#0f0c09] p-2 text-base" />
      </label>}
      <p className="text-sm text-[#cbbfac]">Все позиции уйдут в YCLIENTS одним сохранением. Статус записи и оплаты не меняются.</p>
      <div className="flex flex-wrap gap-2">
        <button className={primaryButtonClass} disabled={pending}>{pending ? 'Сохранение…' : 'Сохранить запись'}</button>
        <button type="button" className={buttonClass} disabled={pending} onClick={() => setCart([])}>Очистить список</button>
      </div>
    </form>}
    </section>}
  </article>;
}

const HOUR = 3_600_000;
const ROW = 56;

function JournalGrid({ date, today, records, baths, selected, onSelect, onSlot }: {
  date: string; today: string; records: JournalCard[]; baths: BathChoice[]; selected: number | null; onSelect: (id: number) => void; onSlot: (slot: Slot) => void;
}) {
  const [hover, setHover] = useState<{ bath: string; half: number } | null>(null);
  const halfAt = (event: React.MouseEvent<HTMLDivElement>) => event.target === event.currentTarget && event.currentTarget.dataset.bookable
    ? Math.min(47, Math.max(0, Math.floor((event.clientY - event.currentTarget.getBoundingClientRect().top) / (ROW / 2)))) : null;
  const clock = (half: number) => `${String(Math.floor(half / 2)).padStart(2, '0')}:${half % 2 ? '30' : '00'}`;
  const day = Date.parse(`${date}T00:00:00+10:00`);
  const top = (time: number) => (Math.min(Math.max(time, day), day + 24 * HOUR) - day) / HOUR * ROW;
  const scroller = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(timer); }, []);
  const first = Math.min(...records.map((item) => Math.max(item.start, day)), day + 9 * HOUR);
  useEffect(() => { scroller.current?.scrollTo({ top: Math.max(0, top(first) - ROW / 2) }); }, [date, first]);
  const columns = { gridTemplateColumns: `52px repeat(${baths.length}, minmax(170px, 1fr))` };
  const lines = { backgroundImage: `linear-gradient(rgba(214,161,95,.22) 1px, transparent 1px), linear-gradient(rgba(214,161,95,.08) 1px, transparent 1px)`,
    backgroundSize: `100% ${ROW}px, 100% ${ROW / 2}px` };
  return <div ref={scroller} className="max-h-[calc(100vh-220px)] min-h-[420px] overflow-auto rounded-lg border border-[#d6a15f]/30 bg-[#15110d]">
    <div className="grid min-w-fit" style={columns}>
      <div className="sticky left-0 top-0 z-30 border-b border-[#d6a15f]/30 bg-[#1d1813]" />
      {baths.map((bath) => <div key={bath.id} className="sticky top-0 z-20 border-b border-l border-[#d6a15f]/30 bg-[#1d1813] px-3 py-2">
        <b className="block truncate text-sm">{bath.title}</b>
        <span className="text-xs text-[#cbbfac]">{records.filter((item) => item.bathId === bath.id).length} зап.</span>
      </div>)}
      <div className="sticky left-0 z-10 bg-[#15110d]" style={{ height: 24 * ROW }}>
        {Array.from({ length: 24 }, (_, hour) => <span key={hour} className="absolute right-2 -translate-y-1/2 text-xs font-bold text-[#cbbfac]"
          style={{ top: hour * ROW || 8 }}>{String(hour).padStart(2, '0')}:00</span>)}
      </div>
      {baths.map((bath) => <div key={bath.id} className={`relative border-l border-[#d6a15f]/30 ${bath.tariffs.length ? 'cursor-pointer' : ''}`} style={{ height: 24 * ROW, ...lines }}
        data-bookable={bath.tariffs.length ? 'yes' : undefined} title={bath.tariffs.length ? 'Нажмите на свободное время, чтобы создать запись' : undefined}
        onMouseMove={(event) => { const half = halfAt(event); setHover(half === null ? null : { bath: bath.id, half }); }}
        onMouseLeave={() => setHover(null)}
        onClick={(event) => { const half = halfAt(event); if (half !== null) onSlot({ bath: bath.id, time: clock(half) }); }}>
        {hover?.bath === bath.id && <span className="pointer-events-none absolute inset-x-1 rounded-md border border-dashed border-[#f6bb71]/70 bg-[#f6bb71]/10 px-2 text-xs font-bold leading-[26px] text-[#f6bb71]"
          style={{ top: hover.half * ROW / 2, height: ROW / 2 }}>+ {clock(hover.half)} новая запись</span>}
        {date === today && now >= day && now < day + 24 * HOUR && <i className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-[#f87171]" style={{ top: top(now) }} />}
        {records.filter((item) => item.bathId === bath.id).map((item) => {
          const status = statusLabels[item.status] ?? statusLabels[0];
          const rental = item.services.find((service) => service.kind === 'rental')?.title
            ?? [...item.services, ...item.goods].map((row) => row.quantity > 1 ? `${row.title} × ${row.quantity}` : row.title).join(', ');
          const height = Math.max(top(item.end) - top(item.start), 22);
          return <div key={item.id}>
            <button type="button" onMouseEnter={() => setHover(null)} onClick={() => onSelect(item.id)} aria-pressed={selected === item.id}
              className={`absolute inset-x-1 z-[1] flex flex-col justify-start overflow-hidden rounded-md text-left text-xs text-[#1a1410] shadow transition hover:brightness-110 ${selected === item.id ? 'ring-2 ring-[#f6bb71] ring-offset-1 ring-offset-[#15110d]' : ''}`}
              style={{ top: top(item.start) + 1, height: height - 2, background: `color-mix(in srgb, ${status.color} 72%, #15110d)` }}>
              <span className="flex items-center justify-between gap-1 px-2 py-0.5 font-bold" style={{ background: item.online ? '#7c5aa6' : '#2f8a5f', color: '#fff' }}
                title={item.online ? 'Клиент записался онлайн' : 'Запись добавил администратор'}>
                <span className="truncate">{timeValue(item.start)} – {timeValue(item.end)}{item.start < day || item.end > day + 24 * HOUR ? ' ↪' : ''}</span>
                <span className="shrink-0 font-normal">{status.title}</span>
              </span>
              <span className="block px-2 pt-0.5 font-bold leading-tight">{item.client.name || 'Клиент не указан'}</span>
              {item.client.phone && <span className="block px-2 font-bold leading-tight">{phoneText(item.client.phone)}</span>}
              {rental && <span className="block px-2 leading-tight">{rental}</span>}
              {hasKitchenOrder(item) && <span className="mx-2 mt-0.5 w-fit rounded bg-[#15110d]/80 px-1.5 font-bold text-[#f6bb71]">Есть заказ</span>}
              {item.comment && <span className="block px-2 leading-tight opacity-80">({item.comment})</span>}
            </button>
            {item.cleanUntil > item.end && top(item.cleanUntil) > top(item.end) && <div onMouseEnter={() => setHover(null)} className="absolute cursor-default inset-x-1 overflow-hidden rounded-b-md bg-[#d6a15f]/20 px-2 text-[11px] leading-[20px] text-[#cbbfac]"
              style={{ top: top(item.end), height: top(item.cleanUntil) - top(item.end) }}>{timeValue(item.end)} – {timeValue(item.cleanUntil)} · уборка</div>}
          </div>;
        })}
      </div>)}
    </div>
  </div>;
}

export default function Journal({ today, min, update, mutate, baths, openClient }: {
  today: string; min?: string; update: number; mutate: Mutation; baths: BathChoice[]; openClient: (client: CustomerTarget) => void;
}) {
  const [date, setDate] = useState(today);
  const [refresh, setRefresh] = useState(0);
  const [booking, setBooking] = useState<false | { slot?: Slot }>(false);
  const form = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const detail = useRef<HTMLDivElement>(null);
  const data = useWorkbench<JournalCard[]>({ view: 'journal', date }, refresh + update);
  return <section className="grid gap-3">
    <div className="flex flex-wrap gap-2"><JournalDate date={date} setDate={setDate} min={min} label="Дата журнала" />
      <button className={buttonClass} onClick={() => setRefresh((value) => value + 1)}>Обновить</button>
      <button className={primaryButtonClass} onClick={() => setBooking((value) => value ? false : {})}>Новая запись</button></div>
    <div ref={form} className="scroll-mt-4">{booking && <BookingForm key={`${date}-${booking.slot?.bath}-${booking.slot?.time}`} slot={booking.slot}
      baths={baths} date={date} min={min} mutate={mutate} onClose={() => setBooking(false)} />}</div>
    {'loading' in data && data.loading && <p role="status">Загрузка расписания…</p>}
    {'error' in data && data.error && <p role="alert">{data.error}</p>}
    {'data' in data && data.data && <>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#cbbfac]">
        <span className="flex items-center gap-1"><i className="h-2.5 w-5 rounded-sm bg-[#7c5aa6]" />онлайн-запись</span>
        <span className="flex items-center gap-1"><i className="h-2.5 w-5 rounded-sm bg-[#2f8a5f]" />добавил администратор</span>
        {[0, 2, 1, -1].map((n) => <span key={n} className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: statusLabels[n].color }} />{statusLabels[n].title}</span>)}
      </p>
      <JournalGrid date={date} today={today} records={data.data} baths={[...baths, CAFE_COLUMN]} selected={selected}
        onSelect={(id) => { setSelected(id); setTimeout(() => detail.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }}
        onSlot={(slot) => { setBooking({ slot }); setTimeout(() => form.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }} />
      {!data.data.length && <p>На эту дату записей нет.</p>}
      <div ref={detail} className="scroll-mt-4">
        {data.data.filter((item) => item.id === selected).map((item) => <RecordCard key={item.id} record={item} baths={baths}
          refresh={() => setRefresh(v => v + 1)} mutate={mutate} openClient={openClient} min={min} />)}
      </div>
    </>}
  </section>;
}
