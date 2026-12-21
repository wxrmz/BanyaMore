'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Reveal from '@/components/client/Reveal';
import { BATH_IDS, BATH_NAMES, DEFAULT_WINDOW_PREFS, type BathId, type WindowPrefs } from '@/lib/freeWindows';
import { getExistingSubscription, isIosNeedsInstall, isPushSupported, subscribePush } from '@/lib/pushClient';
import ClientInbox from './ClientInbox';
import type { Categories, Category, SubscriberView } from '@/lib/clientSubscribers';

const ID_KEY = 'banya-client-id';
const CATEGORY_LABELS: Array<{ id: Category; label: string; hint: string }> = [
  { id: 'windows', label: 'Свободные окна', hint: 'Когда появляется подходящее время' },
  { id: 'events', label: 'Мероприятия', hint: 'Банные программы, тематические вечера' },
  { id: 'news', label: 'Новости', hint: 'Изменения в работе, обновления меню' },
  { id: 'offers', label: 'Акции и предложения', hint: 'Специальные цены и сезонные предложения' },
];
const MARKETING: Category[] = ['events', 'news', 'offers'];
const DEFAULT_CATEGORIES: Categories = { windows: true, events: false, news: false, offers: false };
const TIMES = Array.from({ length: 48 }, (_, index) => `${`${Math.floor(index / 2)}`.padStart(2, '0')}:${index % 2 ? '30' : '00'}`);
const DURATIONS = [120, 180, 240, 300, 360, 480];

type Support = 'checking' | 'ok' | 'ios-install' | 'unsupported';

const readId = () => {
  try {
    return localStorage.getItem(ID_KEY);
  } catch {
    return null;
  }
};
const writeId = (id: string | null) => {
  try {
    if (id) localStorage.setItem(ID_KEY, id);
    else localStorage.removeItem(ID_KEY);
  } catch {
  }
};

async function api(method: 'GET' | 'POST' | 'DELETE', body?: unknown, id?: string) {
  const response = await fetch('/api/app/subscription', {
    method,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(id ? { 'X-Subscriber-Id': id } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; id?: string; subscriber?: SubscriberView };
  return { status: response.status, ...payload };
}

const labelClass = 'block text-[12px] font-extrabold uppercase tracking-[0.14em] text-[#b9aea0]';
const fieldClass = 'app-field block h-12 w-full rounded-xl border border-[#d6a15f]/30 bg-[#0d0b08] px-4 text-base font-semibold text-[#f4eee4] [color-scheme:dark] transition-colors duration-200 focus:border-[#d6a15f] focus:outline-none disabled:opacity-50';
const inputClass = `mt-1 ${fieldClass}`;
const SHEET_MS = 420;

function DateField({ label, value, min, onChange }: { label: string; value?: string; min?: string; onChange: (value: string | undefined) => void }) {
  return (
    <label className="block min-w-0">
      <span className={labelClass}>{label}</span>
      <span className="relative mt-1 block">
        <input type="date" value={value ?? ''} min={min} onChange={(event) => onChange(event.target.value || undefined)} onClick={(event) => { try { event.currentTarget.showPicker?.(); } catch {} }} className={`${fieldClass} cursor-pointer ${value ? '' : 'is-empty'}`} />
        {!value ? <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-base font-semibold text-[#8f8577]">Любая</span> : null}
      </span>
    </label>
  );
}

export default function ClientNotifySettings() {
  const [open, setOpen] = useState(false);
  const [support, setSupport] = useState<Support>('checking');
  const [id, setId] = useState<string | null>(null);
  const [view, setView] = useState<SubscriberView | null>(null);
  const [categories, setCategories] = useState<Categories>(DEFAULT_CATEGORIES);
  const [prefs, setPrefs] = useState<WindowPrefs>(DEFAULT_WINDOW_PREFS);
  const [personalData, setPersonalData] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const applyView = useCallback((next: SubscriberView) => {
    setView(next);
    setCategories(next.categories);
    setPrefs(next.windowPrefs);
    setPersonalData(next.consents.personalData);
    setMarketing(next.consents.marketing);
  }, []);

  useEffect(() => {
    setSupport(isIosNeedsInstall() ? 'ios-install' : isPushSupported() ? 'ok' : 'unsupported');
    const stored = readId();
    if (stored) {
      setId(stored);
      void api('GET', undefined, stored).then((result) => {
        if (result.ok && result.subscriber) applyView(result.subscriber);
        else if (result.status === 404) { writeId(null); setId(null); }
      }).catch(() => undefined);
    }
    const openFromHash = () => { if (window.location.hash === '#notify') setOpen(true); };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, [applyView]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setShown(true)); });
      return () => cancelAnimationFrame(frame);
    }
    setShown(false);
    const timer = window.setTimeout(() => setMounted(false), SHEET_MS + 50);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (shown) dialogRef.current?.focus({ preventScroll: true });
  }, [shown]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open]);

  function close() {
    setOpen(false);
    setMessage('');
    if (window.location.hash === '#notify') history.replaceState(history.state, '', window.location.pathname + window.location.search);
  }

  async function save() {
    setMessage('');
    if (!personalData) return setMessage('Отметьте согласие на обработку персональных данных.');
    if (MARKETING.some((category) => categories[category]) && !marketing) {
      return setMessage('Для мероприятий, новостей и акций отметьте согласие на рекламные уведомления.');
    }
    if (!Object.values(categories).some(Boolean)) return setMessage('Выберите хотя бы одну категорию или отключите уведомления полностью.');
    setBusy(true);
    try {
      let subscription = await getExistingSubscription();
      if (!id || !subscription) {
        const keyResponse = await fetch('/api/app/vapid', { cache: 'no-store' });
        const key = (await keyResponse.json().catch(() => ({}))) as { publicKey?: string; message?: string };
        if (!key.publicKey) throw new Error(key.message || 'Уведомления временно недоступны.');
        subscription = await subscribePush(key.publicKey);
      }
      const result = await api('POST', {
        id: id ?? undefined,
        subscription,
        categories,
        windowPrefs: prefs,
        consents: { personalData, marketing },
      });
      if (result.status === 400 && id && /не найдена/.test(result.message ?? '')) {
        writeId(null);
        setId(null);
        throw new Error('Подписка устарела. Нажмите «Сохранить» ещё раз.');
      }
      if (!result.ok || !result.id || !result.subscriber) throw new Error(result.message || 'Не удалось сохранить.');
      writeId(result.id);
      setId(result.id);
      applyView(result.subscriber);
      setMessage(id ? 'Настройки сохранены.' : 'Уведомления включены.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось сохранить.');
    } finally {
      setBusy(false);
    }
  }

  async function unsubscribeAll() {
    if (!id) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await api('DELETE', { id });
      if (!result.ok) throw new Error(result.message || 'Не удалось отключить.');
      writeId(null);
      setId(null);
      setView(null);
      setCategories(DEFAULT_CATEGORIES);
      setPrefs(DEFAULT_WINDOW_PREFS);
      setPersonalData(false);
      setMarketing(false);
      setMessage('Все уведомления отключены, данные подписки удалены.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось отключить.');
    } finally {
      setBusy(false);
    }
  }

  const toggleBath = (bath: BathId) => {
    const current = prefs.baths === 'any' ? [] : prefs.baths;
    const next = current.includes(bath) ? current.filter((item) => item !== bath) : [...current, bath];
    setPrefs({ ...prefs, baths: next.length === 0 || next.length === BATH_IDS.length ? 'any' : next });
  };
  const subscribed = Boolean(id && view && !view.disabled);
  const enabledCount = view ? CATEGORY_LABELS.filter(({ id: category }) => view.categories[category]).length : 0;

  return (
    <>
    <Reveal>
    <section id="notifications" className="scroll-mt-20 rounded-2xl border border-[#d6a15f]/25 bg-[linear-gradient(140deg,#17120c,#0f0c09)] p-5 sm:p-7" aria-labelledby="notify-title">
      <p className="text-[12px] font-extrabold uppercase tracking-[0.2em] text-[#d6a15f]">Уведомления</p>
      <h2 id="notify-title" className="mt-2 font-serif text-3xl font-semibold text-[#f4eee4]">Узнавайте первыми</h2>
      <p className="mt-3 text-base leading-7 text-[#d8cfc2]">
        {subscribed
          ? `Уведомления включены: ${enabledCount} из 4 категорий. Изменить или отключить можно в любой момент.`
          : 'Сообщим, когда освободится время в бане, и расскажем о мероприятиях и акциях. Без регистрации — только на этом устройстве.'}
      </p>
      {support === 'ios-install' ? (
        <p className="mt-3 rounded-xl border border-[#d6a15f]/35 bg-[#d6a15f]/10 px-4 py-3 text-sm font-bold leading-6 text-[#f3d09b]">
          На iPhone: «Поделиться» → «На экран Домой», затем откройте «Баня Море» с иконки и включите уведомления.
        </p>
      ) : null}
      {view?.disabled ? <p className="mt-2 text-sm font-bold text-[#f0b45e]">Браузер перестал принимать уведомления. Включите их снова.</p> : null}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-5 inline-flex min-h-[52px] w-full items-center justify-center rounded-xl bg-[#d6a15f] px-6 text-base font-extrabold text-[#16110c] transition duration-300 hover:bg-[#e5b374] active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f3d09b] sm:w-auto"
      >
        {subscribed ? 'Настроить уведомления' : 'Включить уведомления'}
      </button>
      {id && <ClientInbox key={id} id={id} enabled={Boolean(subscribed && view?.categories.windows)} />}
    </section>
    </Reveal>

      {mounted ? (
        <div
          className={`fixed inset-0 z-50 flex items-end justify-center bg-black/70 transition-opacity duration-300 ease-out sm:items-center sm:p-6 ${shown ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
          onClick={(event) => { if (event.target === event.currentTarget) close(); }}
        >
          <div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="notify-sheet-title"
            className={`max-h-[92svh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-3xl border border-[#d6a15f]/25 bg-[#110e0a] p-5 pb-[max(20px,env(safe-area-inset-bottom))] text-[#f4eee4] outline-none transition-[transform,opacity] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform sm:rounded-3xl sm:p-7 ${shown ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-100 sm:translate-y-6 sm:opacity-0'}`}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="notify-sheet-title" className="font-serif text-2xl font-semibold text-[#f4eee4]">Настройки уведомлений</h2>
              <button type="button" onClick={close} aria-label="Закрыть" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#d6a15f]/30 text-2xl leading-none text-[#f4eee4] transition duration-200 hover:border-[#d6a15f] hover:bg-[#d6a15f]/10 active:scale-95">×</button>
            </div>

            {support === 'ios-install' ? (
              <div className="mt-4 rounded-2xl border border-[#d6a15f]/35 bg-[#d6a15f]/10 p-4 text-sm leading-6 text-[#f3d09b]">
                <p className="font-extrabold">Добавьте на экран «Домой»</p>
                <p className="mt-1">На iPhone уведомления работают из установленного приложения: нажмите «Поделиться» внизу Safari → «На экран Домой», откройте «Баня Море» с иконки и включите уведомления там (iOS 16.4 и новее).</p>
              </div>
            ) : support === 'unsupported' ? (
              <p className="mt-4 rounded-2xl border border-[#d6a15f]/35 bg-[#d6a15f]/10 p-4 text-sm font-bold text-[#f3d09b]">
                Этот браузер не поддерживает уведомления. Откройте страницу в Chrome, Safari, Firefox или Яндекс Браузере.
              </p>
            ) : null}

            <fieldset className="mt-5">
              <legend className={labelClass}>Что присылать</legend>
              <div className="mt-2 grid gap-2">
                {CATEGORY_LABELS.map(({ id: category, label, hint }) => (
                  <label key={category} className={`flex min-h-[56px] cursor-pointer items-center gap-3 rounded-xl border px-4 py-2 transition-colors duration-300 ${categories[category] ? 'border-[#d6a15f]/60 bg-[#d6a15f]/[0.07]' : 'border-[#d6a15f]/20 bg-[#0d0b08]'}`}>
                    <input
                      type="checkbox"
                      checked={categories[category]}
                      onChange={(event) => setCategories({ ...categories, [category]: event.target.checked })}
                      className="h-5 w-5 shrink-0 accent-[#d6a15f]"
                    />
                    <span>
                      <span className="block text-base font-bold text-[#f4eee4]">{label}</span>
                      <span className="block text-sm text-[#b9aea0]">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className={`app-collapse ${categories.windows ? 'is-open' : ''}`} inert={!categories.windows} aria-hidden={!categories.windows}>
              <div>
              <fieldset className="mt-5 min-w-0 rounded-2xl border border-[#d6a15f]/20 p-4">
                <legend className={`${labelClass} px-1`}>Свободные окна</legend>
                <p className="text-sm font-bold text-[#f4eee4]">Бани</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {BATH_IDS.map((bath) => {
                    const checked = prefs.baths === 'any' || prefs.baths.includes(bath);
                    return (
                      <label key={bath} className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors duration-300 ${checked ? 'border-[#d6a15f] text-[#f4eee4]' : 'border-[#d6a15f]/25 text-[#b9aea0]'}`}>
                        <input type="checkbox" checked={checked} onChange={() => toggleBath(bath)} className="h-4 w-4 accent-[#d6a15f]" />
                        {BATH_NAMES[bath]}
                      </label>
                    );
                  })}
                </div>
                <p className="mt-1 text-xs text-[#8f8577]">{prefs.baths === 'any' ? 'Любая баня.' : 'Только выбранные бани.'}</p>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <DateField label="Даты с" value={prefs.dateFrom} onChange={(dateFrom) => setPrefs({ ...prefs, dateFrom })} />
                  <DateField label="по" value={prefs.dateTo} min={prefs.dateFrom} onChange={(dateTo) => setPrefs({ ...prefs, dateTo })} />
                </div>
                <p className="mt-2 text-xs leading-5 text-[#8f8577]">Одна дата — укажите её в обоих полях. Пусто — любые даты.</p>

                <label className="mt-4 block min-w-0">
                  <span className={labelClass}>Дни</span>
                  <select value={prefs.days} onChange={(event) => setPrefs({ ...prefs, days: event.target.value as WindowPrefs['days'] })} className={inputClass}>
                    <option value="any">Любые дни</option>
                    <option value="weekdays">Будни</option>
                    <option value="weekends">Выходные</option>
                  </select>
                </label>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <label className="block min-w-0">
                    <span className={labelClass}>Время с</span>
                    <select
                      value={prefs.timeFrom ?? ''}
                      onChange={(event) => setPrefs(event.target.value ? { ...prefs, timeFrom: event.target.value, timeTo: prefs.timeTo ?? '23:30' } : { ...prefs, timeFrom: undefined, timeTo: undefined })}
                      className={inputClass}
                    >
                      <option value="">Любое</option>
                      {TIMES.map((time) => <option key={time} value={time}>{time}</option>)}
                    </select>
                  </label>
                  <label className="block min-w-0">
                    <span className={labelClass}>до</span>
                    <select
                      value={prefs.timeTo ?? ''}
                      disabled={!prefs.timeFrom}
                      onChange={(event) => setPrefs({ ...prefs, timeTo: event.target.value })}
                      className={inputClass}
                    >
                      {!prefs.timeFrom ? <option value="">Любое</option> : null}
                      {TIMES.filter((time) => time !== prefs.timeFrom).map((time) => <option key={time} value={time}>{time}</option>)}
                    </select>
                  </label>
                </div>

                <label className="mt-4 block min-w-0">
                  <span className={labelClass}>Окно не короче</span>
                  <select value={prefs.minDurationMinutes} onChange={(event) => setPrefs({ ...prefs, minDurationMinutes: Number(event.target.value) })} className={inputClass}>
                    {DURATIONS.map((minutes) => <option key={minutes} value={minutes}>{minutes / 60} ч</option>)}
                  </select>
                </label>

                <div className="mt-4 grid gap-2" role="radiogroup" aria-label="Какие окна">
                  {([
                    ['all', 'Все подходящие свободные окна'],
                    ['sudden', 'Только внезапно освободившиеся (отмена или перенос брони)'],
                  ] as const).map(([mode, label]) => (
                    <label key={mode} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-bold text-[#f4eee4]">
                      <input type="radio" name="window-mode" checked={prefs.mode === mode} onChange={() => setPrefs({ ...prefs, mode })} className="h-5 w-5 accent-[#d6a15f]" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              </div>
            </div>

            <div className="mt-5 grid gap-3 text-sm leading-6 text-[#d8cfc2]">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={personalData} onChange={(event) => setPersonalData(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[#d6a15f]" />
                <span>
                  Согласен(на) на обработку персональных данных «Баня Море»: адреса push-подписки этого устройства и настроек уведомлений — только для отправки уведомлений.
                  Имя и телефон не нужны. Согласие можно отозвать кнопкой «Отключить все уведомления» — данные будут удалены.
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={marketing} onChange={(event) => setMarketing(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[#d6a15f]" />
                <span>Согласен(на) получать рекламные уведомления о мероприятиях, новостях и акциях. Нужно только для этих категорий.</span>
              </label>
            </div>

            <p aria-live="polite" className="mt-4 min-h-[24px] text-sm font-bold text-[#f3d09b]">
              {message ? <span key={message} className="app-rise block">{message}</span> : null}
            </p>

            <div className="mt-2 grid gap-3">
              <button
                type="button"
                onClick={save}
                disabled={busy || support !== 'ok'}
                className="inline-flex min-h-[52px] items-center justify-center rounded-xl bg-[#d6a15f] px-6 text-base font-extrabold text-[#16110c] transition duration-300 hover:bg-[#e5b374] active:scale-[0.98] disabled:opacity-55"
              >
                {busy ? 'Сохраняем…' : subscribed ? 'Сохранить' : 'Включить уведомления'}
              </button>
              {id ? (
                <button
                  type="button"
                  onClick={unsubscribeAll}
                  disabled={busy}
                  className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-[#e07a5f]/50 px-6 text-sm font-extrabold text-[#f0a08a] transition duration-300 hover:bg-[#e07a5f]/10 active:scale-[0.98] disabled:opacity-55"
                >
                  Отключить все уведомления
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
