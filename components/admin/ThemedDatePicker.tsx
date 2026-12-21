'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { vladivostokDate } from '@/lib/vladivostokTime';

const longDate = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Vladivostok',
});
export const dateLabel = (value: string) => longDate.format(new Date(value + 'T00:00:00+10:00'));

const calendarMonths = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];
const calendarWeekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const parseIsoDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return { year, month: month - 1, day };
};

const isoDate = (year: number, month: number, day: number) =>
  `${year}-${`${month + 1}`.padStart(2, '0')}-${`${day}`.padStart(2, '0')}`;

export const shortDate = (value: string) => {
  const { year, month, day } = parseIsoDate(value);
  return `${`${day}`.padStart(2, '0')}.${`${month + 1}`.padStart(2, '0')}.${year}`;
};

export function ThemedDatePicker({
  value,
  onChange,
  embedded = false,
  compact = false,
  shiftLeft = false,
  showIcon = true,
  popoverAlign = 'left',
  ariaLabel = 'Выбрать день для итогов и бань',
  allowedDates,
  minDate,
  currentDate,
}: {
  value: string;
  onChange: (value: string) => void;
  embedded?: boolean;
  compact?: boolean;
  shiftLeft?: boolean;
  showIcon?: boolean;
  popoverAlign?: 'left' | 'right';
  ariaLabel?: string;
  allowedDates?: readonly string[];
  minDate?: string;
  currentDate?: string;
}) {
  const selected = useMemo(() => parseIsoDate(value), [value]);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ year: selected.year, month: selected.month });
  const rootRef = useRef<HTMLDivElement>(null);
  const todayValue = currentDate ?? vladivostokDate();

  useEffect(() => {
    if (!open) setView({ year: selected.year, month: selected.month });
  }, [open, selected.month, selected.year]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const days = useMemo(() => {
    const leadingDays = (new Date(view.year, view.month, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
    const cellCount = Math.ceil((leadingDays + daysInMonth) / 7) * 7;
    return Array.from({ length: cellCount }, (_, index) => {
      const day = index - leadingDays + 1;
      return day > 0 && day <= daysInMonth ? day : null;
    });
  }, [view]);

  const changeMonth = (offset: number) => {
    setView((current) => {
      const date = new Date(current.year, current.month + offset, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });
  };

  const isDateAllowed = (date: string) => {
    if (allowedDates && !allowedDates.includes(date)) return false;
    if (minDate && date < minDate) return false;
    return true;
  };

  const canNavigateMonth = (offset: number) => {
    const target = new Date(view.year, view.month + offset, 1);
    const monthPrefix = `${target.getFullYear()}-${`${target.getMonth() + 1}`.padStart(2, '0')}-`;
    if (allowedDates && !allowedDates.some((date) => date.startsWith(monthPrefix))) return false;
    if (minDate) {
      const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0);
      if (isoDate(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate()) < minDate) return false;
    }
    return true;
  };

  const chooseDate = (day: number) => {
    const nextDate = isoDate(view.year, view.month, day);
    if (!isDateAllowed(nextDate)) return;
    onChange(nextDate);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={embedded ? `relative min-w-0 ${showIcon ? 'flex-[1.15] sm:w-[224px] sm:flex-none' : 'flex-1'}` : 'relative w-full sm:w-auto'}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`flex min-h-[56px] w-full cursor-pointer items-center justify-center whitespace-nowrap bg-[#0f0c09] text-center font-extrabold text-[#f4eee4] outline-none transition-[transform,box-shadow,border-color,background-color] duration-300 ease-out hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.985] focus:bg-[#d6a15f]/5 ${compact ? 'text-lg sm:text-xl' : 'text-2xl'} ${
          embedded
            ? `rounded-lg hover:bg-[#d6a15f]/5 ${compact ? 'px-1.5 sm:px-3' : 'px-3'}`
            : 'rounded-lg border border-[#d6a15f]/35 px-5 hover:border-[#d6a15f]/70 hover:shadow-[0_8px_24px_rgba(214,161,95,0.08)] focus:border-[#d6a15f] sm:w-[265px]'
        }`}
      >
        <span className={`flex items-center justify-center ${!embedded ? '-translate-x-2' : shiftLeft ? 'md:-translate-x-[24px]' : ''}`}>
          {showIcon && (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className={`${compact ? 'mr-2 h-6 w-6 sm:mr-3 sm:h-8 sm:w-8' : embedded ? 'mr-3 h-8 w-8 sm:h-9 sm:w-9' : 'mr-4 h-8 w-8 sm:mr-5 sm:h-9 sm:w-9'} shrink-0 text-[#d6a15f]`} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M7 3v3m10-3v3M4.5 9.5h15M6.5 5h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" />
            </svg>
          )}
          <span>{shortDate(value)}</span>
        </span>
      </button>

        <div
          aria-hidden={!open}
          className={`absolute top-full z-50 mt-3 w-[min(330px,calc(100vw-3rem))] origin-top rounded-xl border border-[#d6a15f]/55 bg-[#15110d] p-4 shadow-[0_24px_70px_rgba(0,0,0,0.7)] transition-[opacity,transform,visibility] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${popoverAlign === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left'} ${open ? 'visible translate-y-0 scale-100 opacity-100' : 'invisible pointer-events-none -translate-y-2 scale-[0.97] opacity-0'}`}
        >
          <div className="mb-4 flex items-center justify-between">
            <button type="button" aria-label="Предыдущий месяц" onClick={() => changeMonth(-1)} disabled={!canNavigateMonth(-1)} className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#d6a15f]/30 text-[#d6a15f] transition hover:border-[#d6a15f] hover:bg-[#d6a15f]/10 disabled:cursor-not-allowed disabled:opacity-30">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-5 w-5"><path strokeLinecap="round" strokeLinejoin="round" d="m15 18-6-6 6-6" /></svg>
            </button>
            <div className="text-center">
              <div className="text-lg font-extrabold text-[#f4eee4]">{calendarMonths[view.month]}</div>
              <div className="text-xs font-extrabold tracking-[0.14em] text-[#d6a15f]">{view.year}</div>
            </div>
            <button type="button" aria-label="Следующий месяц" onClick={() => changeMonth(1)} disabled={!canNavigateMonth(1)} className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#d6a15f]/30 text-[#d6a15f] transition hover:border-[#d6a15f] hover:bg-[#d6a15f]/10 disabled:cursor-not-allowed disabled:opacity-30">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="h-5 w-5"><path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" /></svg>
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarWeekdays.map((weekday) => (
              <div key={weekday} className="pb-2 text-center text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#8f857a]">{weekday}</div>
            ))}
            {days.map((day, index) => {
              if (!day) return <span key={`empty-${index}`} className="h-9" />;
              const cellValue = isoDate(view.year, view.month, day);
              const isSelected = cellValue === value;
              const isToday = cellValue === todayValue;
              const isAllowed = isDateAllowed(cellValue);
              return (
                <button
                  key={cellValue}
                  type="button"
                  aria-label={dateLabel(cellValue)}
                  aria-pressed={isSelected}
                  disabled={!isAllowed}
                  onClick={() => chooseDate(day)}
                  className={`h-9 rounded-md text-sm font-extrabold transition ${
                    !isAllowed
                      ? 'cursor-not-allowed text-[#81776d]/35'
                      : isSelected
                      ? 'bg-[#d6a15f] text-[#15110d] shadow-[0_0_0_1px_rgba(214,161,95,0.4)]'
                      : isToday
                        ? 'border border-[#d6a15f]/70 text-[#f0b45e] hover:bg-[#d6a15f]/10'
                        : 'text-[#ded3c5] hover:bg-[#d6a15f]/15 hover:text-[#f4eee4]'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              onChange(todayValue);
              setOpen(false);
            }}
            className="mt-4 w-full rounded-lg border border-[#d6a15f]/30 py-2 text-xs font-extrabold uppercase tracking-[0.12em] text-[#d6a15f] transition hover:border-[#d6a15f] hover:bg-[#d6a15f]/10"
          >
            Сегодня
          </button>
        </div>
    </div>
  );
}
