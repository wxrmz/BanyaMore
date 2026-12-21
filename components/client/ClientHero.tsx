'use client';

import { useEffect, useState } from 'react';
import { usePreloaderDone } from '@/lib/preloader';
import { vladivostokDateTime } from '@/lib/vladivostokTime';
import { addDaysIso, BATH_NAMES, extractFreeWindows, minutesToTime, type FreeWindow } from '@/lib/freeWindows';

const REQUEST_DAYS = 3;

type State =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; next: FreeWindow | null; moreToday: number; today: string };

const greetingFor = (minutes: number) => {
  const hour = Math.floor(minutes / 60);
  if (hour < 5) return 'Доброй ночи';
  if (hour < 12) return 'Доброе утро';
  if (hour < 18) return 'Добрый день';
  return 'Добрый вечер';
};

const dayLabel = (date: string, today: string) => {
  if (date === today) return 'Сегодня';
  if (date === addDaysIso(today, 1)) return 'Завтра';
  const [, month, day] = date.split('-').map(Number);
  return new Date(2000, month - 1, day).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
};

const durationLabel = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} ч` : '', rest ? `${rest} мин` : ''].filter(Boolean).join(' ');
};

const windowsWord = (count: number) => {
  const last = count % 10;
  const lastTwo = count % 100;
  if (last === 1 && lastTwo !== 11) return 'окно';
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return 'окна';
  return 'окон';
};

const FACTS = ['3 бани', '24/7', 'от 3000 ₽ / час'];

export default function ClientHero() {
  const revealed = usePreloaderDone();
  const [greeting, setGreeting] = useState('Добро пожаловать');
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const now = vladivostokDateTime();
    setGreeting(greetingFor(now.minutes));

    fetch(`/api/yclients/availability?from=${now.date}&days=${REQUEST_DAYS}`, { cache: 'no-store', signal: controller.signal })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('availability'))))
      .then((payload: { ok?: boolean; baths?: Parameters<typeof extractFreeWindows>[0] }) => {
        if (!payload.ok || !Array.isArray(payload.baths)) throw new Error('availability');
        const windows = extractFreeWindows(payload.baths, { now, onlyDates: [now.date, addDaysIso(now.date, 1)] });
        const next = windows[0] ?? null;
        const moreToday = windows.filter((item) => item.date === now.date && item !== next).length;
        setState({ status: 'ready', next, moreToday, today: now.date });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'error' });
      });

    return () => controller.abort();
  }, []);

  const rise = (step: number) => ({
    className: `app-enter ${revealed ? 'is-in' : ''}`,
    style: { '--enter-delay': `${150 + step * 80}ms` } as React.CSSProperties,
  });

  const openWindow = (key: string) => {
    window.dispatchEvent(new CustomEvent('banyamore:select-calendar-window', { detail: { key } }));
  };

  const next = state.status === 'ready' ? state.next : null;

  return (
    <section id="about" aria-labelledby="hello-title" className="scroll-mt-20">
      <p {...rise(0)} className={`${rise(0).className} text-[15px] text-[#b9aea0]`}>{greeting}</p>
      <h1
        id="hello-title"
        {...rise(1)}
        className={`${rise(1).className} mt-1 font-serif text-[clamp(2rem,8.5vw,3rem)] font-semibold leading-[1.05] text-[#f8f2e8] [text-wrap:balance]`}
      >
        Пар на дровах у&nbsp;самого моря
      </h1>

      <div
        {...rise(2)}
        className={`${rise(2).className} mt-6 rounded-[24px] border border-[#d6a15f]/30 bg-[#14100c] p-5`}
        aria-live="polite"
      >
        <p className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#d6a15f]">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full transition-colors duration-500 ${next ? 'animate-pulse bg-[#7bc47f]' : 'bg-[#d6a15f]/50'}`}
          />
          Ближайшее свободное
        </p>

        {state.status === 'loading' ? (
          <div aria-label="Загружаем свободное время">
            <div className="mt-3 h-7 w-3/4 animate-pulse rounded-lg bg-[#f4eee4]/10" />
            <div className="mt-2 h-4 w-1/2 animate-pulse rounded bg-[#f4eee4]/10" />
            <div className="mt-4 h-[52px] animate-pulse rounded-2xl bg-[#d6a15f]/15" />
          </div>
        ) : (
          <div key={state.status} className="app-rise">
            {next && state.status === 'ready' ? (
              <>
                <p className="mt-3 font-serif text-[clamp(1.5rem,6.5vw,2rem)] font-semibold leading-tight text-[#f8f2e8]">
                  {next.endMin > 1440
                    ? `${dayLabel(next.date, state.today)}, с ${next.start}`
                    : `${dayLabel(next.date, state.today)}, ${next.start}–${minutesToTime(next.endMin)}`}
                </p>
                <p className="mt-1 text-[14px] text-[#b9aea0]">
                  {BATH_NAMES[next.bathId]} · {next.endMin > 1440 ? `до ${dayLabel(addDaysIso(next.date, Math.floor(next.endMin / 1440)), state.today).toLowerCase()} ${minutesToTime(next.endMin)} · ` : ''}
                  свободно {durationLabel(next.durationMinutes)}
                </p>
                <button
                  type="button"
                  onClick={() => openWindow(next.key)}
                  className="mt-4 inline-flex min-h-[52px] w-full items-center justify-center rounded-2xl bg-[#d6a15f] px-6 text-[15px] font-extrabold text-[#16110c] transition duration-300 hover:bg-[#e5b374] active:scale-[0.98]"
                >
                  Забронировать
                </button>
              </>
            ) : (
              <>
                <p className="mt-3 font-serif text-[1.4rem] font-semibold leading-tight text-[#f8f2e8]">
                  {state.status === 'error' ? 'Не получилось загрузить окна' : 'Сегодня и завтра всё занято'}
                </p>
                <p className="mt-1 text-[14px] text-[#b9aea0]">
                  {state.status === 'error' ? 'Расписание и онлайн-запись — ниже.' : 'Посмотрите другие дни или включите уведомления.'}
                </p>
                <a
                  href="#schedule"
                  className="mt-4 inline-flex min-h-[52px] w-full items-center justify-center rounded-2xl bg-[#d6a15f] px-6 text-[15px] font-extrabold text-[#16110c] transition duration-300 hover:bg-[#e5b374] active:scale-[0.98]"
                >
                  Открыть расписание
                </a>
              </>
            )}
          </div>
        )}
      </div>

      <div {...rise(3)} className={`${rise(3).className} mt-3 grid grid-cols-2 gap-3`}>
        <a
          href="#schedule"
          className="rounded-2xl border border-[#d6a15f]/15 bg-[#14100c] p-4 transition duration-300 hover:border-[#d6a15f]/50 active:scale-[0.98]"
        >
          <span className="block text-[12px] text-[#b9aea0]">Ещё сегодня</span>
          <span className="mt-1 block text-[15px] font-bold text-[#f4eee4]">
            {state.status === 'ready' ? (state.moreToday ? `${state.moreToday} ${windowsWord(state.moreToday)}` : 'Нет окон') : 'Расписание'}
          </span>
        </a>
        <a
          href="#notify"
          className="rounded-2xl border border-[#d6a15f]/15 bg-[#14100c] p-4 transition duration-300 hover:border-[#d6a15f]/50 active:scale-[0.98]"
        >
          <span className="block text-[12px] text-[#b9aea0]">Уведомить</span>
          <span className="mt-1 block text-[15px] font-bold text-[#d6a15f]">о новых окнах</span>
        </a>
      </div>

      <div {...rise(4)} className={`${rise(4).className} relative mt-3 h-40 overflow-hidden rounded-[24px] border border-[#d6a15f]/15`}>
        <picture className={`app-enter app-enter--zoom absolute inset-0 block ${revealed ? 'is-in' : ''}`}>
          <source srcSet="/images/hero-mobile.avif" type="image/avif" />
          <source srcSet="/images/hero-mobile.webp" type="image/webp" />
          <img src="/images/hero-main.jpg" alt="Бани комплекса на берегу моря" className="h-full w-full object-cover" />
        </picture>
        <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(180deg,transparent_35%,rgba(8,7,6,0.85)_100%)]" />
        <ul className="absolute inset-x-3 bottom-3 flex flex-wrap gap-1.5">
          {FACTS.map((fact) => (
            <li key={fact} className="rounded-full border border-[#f4eee4]/20 bg-[#080706]/55 px-3 py-1 text-[12px] font-bold text-[#f4eee4] backdrop-blur-md">
              {fact}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
