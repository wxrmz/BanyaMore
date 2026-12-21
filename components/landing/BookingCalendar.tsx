'use client';

import { AnimatePresence, motion, useInView, usePresence } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowIcon } from '@/components/landing/ArrowIcon';
import { vladivostokDateTime } from '@/lib/vladivostokTime';
import { buildBookingUrl, type CalendarBath, type CalendarDay, type CalendarSlot } from '@/lib/bookingUrl';
import { addDaysIso, minutesToTime, timeToMinutes } from '@/lib/freeWindows';
import BathHouseMark from '@/components/landing/BathHouseMark';
import { magneticRef } from '@/lib/magnetic';
import { usePreloaderDone } from '@/lib/preloader';

type AvailabilityResponse = {
  ok: boolean;
  companyId?: string;
  bookingUrl: string;
  message?: string;
  baths?: CalendarBath[];
  days?: CalendarDay[];
};

type CalendarNoteResponse = {
  ok: boolean;
  text?: string;
};

const currentDateTime = () => vladivostokDateTime();

const todayDate = () => currentDateTime().date;

const moveToMonth = (date: string, amount: number) => {
  const [year, month] = date.split('-').map(Number);
  const next = new Date(year, month - 1 + amount, 1);
  const nextYear = next.getFullYear();
  const nextMonth = `${next.getMonth() + 1}`.padStart(2, '0');
  return `${nextYear}-${nextMonth}-01`;
};

const SLOT_GROUPS = [
  { id: 'night', title: 'Ночь', from: '00:00', to: '05:30' },
  { id: 'morning', title: 'Утро', from: '06:00', to: '11:30' },
  { id: 'day', title: 'День', from: '12:00', to: '17:30' },
  { id: 'evening', title: 'Вечер', from: '18:00', to: '23:30' },
];

const isInRange = (time: string, from: string, to: string) => time >= from && time <= to;

const FULL_DAY_TIMES = Array.from({ length: 48 }, (_, index) => {
  const minutes = index * 30;
  const hour = `${Math.floor(minutes / 60)}`.padStart(2, '0');
  const minute = `${minutes % 60}`.padStart(2, '0');
  return `${hour}:${minute}`;
});
const VISIBLE_DAYS = 7;
const REQUEST_DAYS = VISIBLE_DAYS + 1;
const CLEANING_MINUTES = 30;
const SLOT_INTERVAL_MINUTES = 30;

const daysThroughMonthEnd = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  return Math.max(lastDay - day + 1, 1);
};

const daysFromMonday = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return (new Date(year, month - 1, day).getDay() + 6) % 7;
};

const normalizeSlots = (slots: CalendarSlot[] = []) => {
  const byTime = new Map(slots.map((slot) => [slot.time, slot]));
  return FULL_DAY_TIMES.map((time) => byTime.get(time) ?? { time, available: false });
};

const isPastSlotTime = (date: string, time: string, currentDate: string, currentMinutes: number) => {
  if (date < currentDate) {
    return true;
  }

  if (date > currentDate) {
    return false;
  }

  return timeToMinutes(time) + SLOT_INTERVAL_MINUTES <= currentMinutes;
};

const RESIZE_MS = 650;
const RESIZE_EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';
function SelectedTimePanel({ panelRef, children }: { panelRef: React.Ref<HTMLDivElement>; children: React.ReactNode }) {
  const [isPresent, safeToRemove] = usePresence();
  useEffect(() => {
    if (isPresent) return;
    const timer = window.setTimeout(() => safeToRemove?.(), RESIZE_MS);
    return () => window.clearTimeout(timer);
  }, [isPresent, safeToRemove]);
  return (
    <div
      ref={isPresent ? panelRef : undefined}
      aria-hidden={isPresent ? undefined : true}
      className={`${isPresent ? 'schedule-selected-reveal relative' : 'schedule-selected-collapse pointer-events-none absolute inset-x-0'} mt-5 overflow-hidden rounded-xl bg-[#21170f]/55`}
    >
      {children}
    </div>
  );
}

const LAYOUT_MOTION = { duration: RESIZE_MS / 1000, ease: [0.65, 0, 0.35, 1] } as const;
const READY_VARIANTS = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.2, staggerChildren: 0.07, delayChildren: 0.04 } },
};
const READY_ITEM = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] } },
} as const;

export default function BookingCalendar({ deferUntilNear = false }: { deferUntilNear?: boolean }) {
  const sectionRef = useRef<HTMLElement>(null);
  const nearSchedule = useInView(sectionRef, { once: true, margin: '1250px 0px' });
  const [requested, setRequested] = useState(!deferUntilNear);
  const shouldLoad = requested || nearSchedule;
  const selectedTimePanelRef = useRef<HTMLDivElement | null>(null);
  const calendarPanelRef = useRef<HTMLDivElement | null>(null);
  const calendarContentRef = useRef<HTMLDivElement | null>(null);
  const statusRef = useRef<'loading' | 'ready' | 'error'>('loading');
  const refitPanelRef = useRef<() => void>(() => {});
  const selectedTimePanelVisibleRef = useRef(false);
  const [deepLink, setDeepLink] = useState<{ bathId: string; date: string; time: string } | null>(null);
  const [pendingStartTime, setPendingStartTime] = useState('');
  const [scrollToSchedule, setScrollToSchedule] = useState(false);
  const preloaderDone = usePreloaderDone();
  const [baths, setBaths] = useState<CalendarBath[]>([]);
  const [selectedBathId, setSelectedBathId] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [currentDate, setCurrentDate] = useState(todayDate);
  const [currentMinutes, setCurrentMinutes] = useState(() => currentDateTime().minutes);
  const [weekStart, setWeekStart] = useState(todayDate);
  const [selectedStartTime, setSelectedStartTime] = useState('');
  const [selectedDurationMinutes, setSelectedDurationMinutes] = useState<number | null>(null);
  const [bookingUrl, setBookingUrl] = useState('https://n1437834.yclients.com/');
  const [companyId, setCompanyId] = useState('1300176');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [calendarNote, setCalendarNote] = useState('');
  const [isMonthExpanded, setIsMonthExpanded] = useState(false);
  const [requestedBathId, setRequestedBathId] = useState('');
  const monthDayCount = useMemo(() => daysThroughMonthEnd(weekStart), [weekStart]);
  const dateStripRef = useRef<HTMLDivElement | null>(null);
  const [stripScroll, setStripScroll] = useState({ start: 0, size: 1 });
  const measureStrip = () => {
    const strip = dateStripRef.current;
    if (!strip || strip.scrollWidth <= 0) return;
    const size = Math.min(strip.clientWidth / strip.scrollWidth, 1);
    const start = strip.scrollWidth > strip.clientWidth ? (strip.scrollLeft / strip.scrollWidth) : 0;
    setStripScroll((current) => (Math.abs(current.start - start) < 0.005 && Math.abs(current.size - size) < 0.005 ? current : { start, size }));
  };
  const requestDays = isMonthExpanded ? monthDayCount + 1 : REQUEST_DAYS;

  statusRef.current = status;

  useEffect(() => {
    const panel = calendarPanelRef.current;
    const content = calendarContentRef.current;
    if (!panel || !content) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let lastWidth = -1;
    let frameId = 0;
    const fit = () => {
      if (statusRef.current === 'loading' && !content.querySelector('.bath-loader')) {
        panel.style.overflow = 'hidden';
        return;
      }
      const style = getComputedStyle(panel);
      const frame = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'] as const;
      const height = content.offsetHeight + frame.reduce((sum, key) => sum + parseFloat(style[key]), 0);
      const animated = !reducedMotion && lastWidth === content.offsetWidth;
      lastWidth = content.offsetWidth;
      if (animated && Math.abs(parseFloat(panel.style.height) - height) < 1) {
        panel.style.overflow = '';
        return;
      }
      panel.style.transition = animated ? `height ${RESIZE_MS}ms ${RESIZE_EASE}` : 'none';
      panel.style.overflow = animated ? 'hidden' : '';
      panel.style.height = `${height}px`;
    };
    const release = (event: TransitionEvent) => {
      if (event.target === panel && event.propertyName === 'height') panel.style.overflow = '';
    };

    const refit = () => {
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(fit);
    };
    refitPanelRef.current = refit;
    const observer = new ResizeObserver(refit);
    observer.observe(content);
    panel.addEventListener('transitionend', release);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frameId);
      refitPanelRef.current = () => {};
      panel.removeEventListener('transitionend', release);
      panel.style.height = '';
      panel.style.transition = '';
      panel.style.overflow = '';
    };
  }, []);

  useEffect(() => {
    refitPanelRef.current();
  }, [status]);

  useEffect(() => {
    let timer: number;

    const syncCurrentTime = () => {
      const nextCurrentDateTime = currentDateTime();
      setCurrentDate(nextCurrentDateTime.date);
      setCurrentMinutes(nextCurrentDateTime.minutes);

      const now = new Date();
      const nextMinuteDelay = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 100;
      timer = window.setTimeout(syncCurrentTime, Math.max(nextMinuteDelay, 1000));
    };

    syncCurrentTime();

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handleBathSelection = (event: Event) => {
      const bathId = (event as CustomEvent<{ bathId?: string }>).detail?.bathId;

      if (bathId) {
        setRequested(true);
        setRequestedBathId(bathId);
      }
    };

    window.addEventListener('banyamore:select-calendar-bath', handleBathSelection);
    return () => window.removeEventListener('banyamore:select-calendar-bath', handleBathSelection);
  }, []);

  useEffect(() => {
    setWeekStart((value) => (value < currentDate ? currentDate : value));
  }, [currentDate]);

  useEffect(() => {
    if (!shouldLoad) return;
    const controller = new AbortController();

    async function loadAvailability() {
      setStatus('loading');

      try {
        const response = await fetch(`/api/yclients/availability?from=${weekStart}&days=${requestDays}`, {
          cache: 'no-store', signal: controller.signal,
        });
        const payload = (await response.json()) as AvailabilityResponse;

        if (controller.signal.aborted) {
          return;
        }

        setBookingUrl(payload.bookingUrl || 'https://n1437834.yclients.com/');
        setCompanyId(payload.companyId || '1300176');

        const fallbackBaths = payload.days?.length
          ? [
              {
                id: 'all',
                title: 'Все бани',
                freeCount: payload.days.reduce((sum, day) => sum + day.freeCount, 0),
                staffId: 0,
                bookingServices: [],
                days: payload.days,
              },
            ]
          : [];
        const nextBaths = payload.baths?.length ? payload.baths : fallbackBaths;

        if (!response.ok || !payload.ok || !nextBaths.length) {
          setBaths([]);
          setMessage('Пока не можем показать свободные окна, но онлайн-запись доступна по кнопке ниже.');
          setStatus('error');
          return;
        }

        setBaths(nextBaths);
        setSelectedBathId((currentBathId) =>
          nextBaths.some((bath) => bath.id === currentBathId) ? currentBathId : nextBaths[0]?.id ?? '',
        );
        setSelectedDate((currentSelectedDate) =>
          nextBaths.some((bath) => bath.days.some((day) => day.date === currentSelectedDate))
            ? currentSelectedDate
            : nextBaths[0]?.days[0]?.date ?? '',
        );
        setMessage('');
        setStatus('ready');
      } catch {
        if (!controller.signal.aborted) {
          setBaths([]);
          setMessage('Пока не можем показать свободные окна, но онлайн-запись доступна по кнопке ниже.');
          setStatus('error');
        }
      }
    }

    loadAvailability();

    return () => {
      controller.abort();
    };
  }, [weekStart, requestDays, reloadKey, shouldLoad]);

  useEffect(() => {
    if (!shouldLoad) return;
    const controller = new AbortController();

    async function loadCalendarNote() {
      try {
        const response = await fetch('/api/calendar-note', { cache: 'no-store', signal: controller.signal });
        const payload = (await response.json()) as CalendarNoteResponse;

        if (!controller.signal.aborted && response.ok && payload.ok) {
          setCalendarNote((payload.text ?? '').trim());
        }
      } catch {
        if (!controller.signal.aborted) {
          setCalendarNote('');
        }
      }
    }

    loadCalendarNote();

    return () => {
      controller.abort();
    };
  }, [shouldLoad]);

  const selectedBath = useMemo(() => baths.find((bath) => bath.id === selectedBathId) ?? baths[0], [baths, selectedBathId]);
  const days = selectedBath?.days ?? [];
  const displayedDayCount = isMonthExpanded ? monthDayCount : VISIBLE_DAYS;
  const visibleDays = useMemo(() => days.slice(0, displayedDayCount), [days, displayedDayCount]);
  const expandedLeadingDays = isMonthExpanded && visibleDays[0] ? daysFromMonday(visibleDays[0].date) : 0;
  const hasHiddenMonthDays = monthDayCount > VISIBLE_DAYS;
  const selectedDay = useMemo(() => visibleDays.find((day) => day.date === selectedDate) ?? visibleDays[0] ?? days[0], [days, visibleDays, selectedDate]);
  const selectedDayIndex = useMemo(() => days.findIndex((day) => day.date === selectedDay?.date), [days, selectedDay?.date]);
  const selectedSlots = useMemo(() => normalizeSlots(selectedDay?.slots), [selectedDay]);
  const selectedSlotsByOffset = useMemo(() => {
    const slotsByOffset = new Map<number, CalendarSlot>();

    if (selectedDayIndex < 0) {
      return slotsByOffset;
    }

    [0, 1].forEach((dayOffset) => {
      const day = days[selectedDayIndex + dayOffset];

      if (!day) {
        return;
      }

      normalizeSlots(day.slots).forEach((slot) => {
        slotsByOffset.set(dayOffset * 24 * 60 + timeToMinutes(slot.time), slot);
      });
    });

    return slotsByOffset;
  }, [days, selectedDayIndex]);
  const selectedSlot = useMemo(
    () => selectedSlots.find((slot) => slot.time === selectedStartTime),
    [selectedSlots, selectedStartTime],
  );
  const durationOptions = useMemo(() => {
    if (!selectedBath || !selectedStartTime) {
      return [];
    }

    const start = timeToMinutes(selectedStartTime);
    const minimumDuration = selectedBath.bookingServices[0]?.durationMinutes ?? 120;

    return selectedBath.bookingServices.filter((service) => {
      if (service.durationMinutes <= minimumDuration) {
        return selectedSlot?.available && selectedSlot.canStartBooking !== false;
      }

      const end = start + service.durationMinutes;
      const requiredEnd = end + CLEANING_MINUTES;

      for (let cursor = start; cursor < requiredEnd; cursor += 30) {
        const slot = selectedSlotsByOffset.get(cursor);

        if (!slot?.available) {
          return false;
        }
      }

      return true;
    });
  }, [selectedBath, selectedSlot, selectedSlotsByOffset, selectedStartTime]);
  const selectedService = useMemo(
    () => durationOptions.find((service) => service.durationMinutes === selectedDurationMinutes) ?? durationOptions[0],
    [durationOptions, selectedDurationMinutes],
  );
  const selectedEndTime =
    selectedStartTime && selectedService ? minutesToTime(timeToMinutes(selectedStartTime) + selectedService.durationMinutes) : '';
  const selectedBookingUrl =
    selectedBath && selectedDay && selectedStartTime && selectedService
      ? buildBookingUrl(bookingUrl, companyId, selectedBath, selectedDay.date, selectedStartTime, selectedService)
      : bookingUrl;
  const isLoadingSchedule = status === 'loading';
  const canGoBack = weekStart > currentDate && !isLoadingSchedule;
  const canGoForward = !isLoadingSchedule;

  const stripObserverRef = useRef<ResizeObserver | null>(null);
  const attachDateStrip = useCallback((node: HTMLDivElement | null) => {
    stripObserverRef.current?.disconnect();
    dateStripRef.current = node;
    if (!node) return;
    stripObserverRef.current = new ResizeObserver(() => measureStrip());
    stripObserverRef.current.observe(node);
  }, []);
  useEffect(() => {
    const frame = window.requestAnimationFrame(measureStrip);
    return () => window.cancelAnimationFrame(frame);
  });

  useEffect(() => {
    if (!requestedBathId) {
      return;
    }

    const requestedBath = baths.find((bath) => bath.id === requestedBathId);

    if (!requestedBath) {
      return;
    }

    setSelectedBathId(requestedBath.id);
    setSelectedDate((currentDate) =>
      requestedBath.days.slice(0, displayedDayCount).some((day) => day.date === currentDate)
        ? currentDate
        : requestedBath.days[0]?.date ?? '',
    );
    setSelectedStartTime('');
    setSelectedDurationMinutes(null);
    setRequestedBathId('');
  }, [baths, displayedDayCount, requestedBathId]);

  useEffect(() => {
    setSelectedStartTime('');
    setSelectedDurationMinutes(null);
  }, [selectedBath?.id, selectedDate]);

  useEffect(() => {
    const openWindow = (value: string) => {
      const match = /^([a-z0-9-]+):(\d{4}-\d{2}-\d{2}):(\d{2}:\d{2})$/.exec(value);
      if (!match) return;
      const [, bathId, date, time] = match;
      setRequested(true);
      setDeepLink({ bathId, date, time });
      setWeekStart(date > todayDate() ? date : todayDate());
    };
    openWindow(new URLSearchParams(window.location.search).get('window') ?? '');
    const handleWindow = (event: Event) => openWindow((event as CustomEvent<{ key?: string }>).detail?.key ?? '');
    window.addEventListener('banyamore:select-calendar-window', handleWindow);
    return () => window.removeEventListener('banyamore:select-calendar-window', handleWindow);
  }, []);

  useEffect(() => {
    if (!deepLink || status !== 'ready') return;
    const bath = baths.find((item) => item.id === deepLink.bathId);
    const day = bath?.days.find((item) => item.date === deepLink.date);
    if (!bath || !day) return;
    setDeepLink(null);
    setSelectedBathId(bath.id);
    setSelectedDate(day.date);
    if (day.slots.some((slot) => slot.time === deepLink.time && slot.available)) setPendingStartTime(deepLink.time);
    setScrollToSchedule(true);
  }, [baths, status, deepLink]);

  useEffect(() => {
    if (!scrollToSchedule || !preloaderDone) return;
    setScrollToSchedule(false);
    document.getElementById('schedule')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [scrollToSchedule, preloaderDone]);

  useEffect(() => {
    if (!pendingStartTime) return;
    setSelectedStartTime(pendingStartTime);
    setPendingStartTime('');
  }, [pendingStartTime]);

  useEffect(() => {
    if (!selectedDay || !selectedStartTime) {
      return;
    }

    if (isPastSlotTime(selectedDay.date, selectedStartTime, currentDate, currentMinutes)) {
      setSelectedStartTime('');
      setSelectedDurationMinutes(null);
    }
  }, [currentDate, currentMinutes, selectedDay?.date, selectedStartTime]);

  useEffect(() => {
    if (!selectedStartTime) {
      return;
    }

    if (!durationOptions.length) {
      setSelectedDurationMinutes(null);
      return;
    }

    if (!durationOptions.some((service) => service.durationMinutes === selectedDurationMinutes)) {
      setSelectedDurationMinutes(durationOptions[0].durationMinutes);
    }
  }, [durationOptions, selectedDurationMinutes, selectedStartTime]);

  useEffect(() => {
    if (!selectedStartTime) {
      selectedTimePanelVisibleRef.current = false;
      return;
    }

    const isOpening = !selectedTimePanelVisibleRef.current;
    selectedTimePanelVisibleRef.current = true;

    if (window.innerWidth > 639) {
      return;
    }

    const scrollFrame = window.requestAnimationFrame(() => {
      const panel = selectedTimePanelRef.current;
      if (!panel) {
        return;
      }

      const headerOffset = 76;
      const entranceTravel = isOpening ? 28 : 0;
      const top = panel.getBoundingClientRect().top + window.scrollY + entranceTravel - headerOffset - 16;
      window.scrollTo({ top, behavior: 'smooth' });
    });

    return () => window.cancelAnimationFrame(scrollFrame);
  }, [selectedStartTime]);

  return (
    <section ref={sectionRef} id="schedule" className="schedule-section layer-mid relative overflow-hidden bg-[#080706] pt-10 pb-14 sm:pt-12 sm:pb-16 lg:pt-16 lg:pb-20">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_16%_18%,rgba(214,161,95,0.12),transparent_34rem),radial-gradient(circle_at_82%_44%,rgba(131,147,154,0.10),transparent_30rem)]" />
      <div className="relative mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-10">
        <div className="mb-10 grid gap-7 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-end">
          <motion.div
            initial={{ y: 28, opacity: 0 }}
            whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true, margin: '-100px' }}
            transition={{ duration: 0.58, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="eyebrow text-[22px] sm:text-[24px] lg:text-[26px]">Запись</div>
            <h2 className="section-title mt-5 max-w-4xl">
              Свободное время
            </h2>
          </motion.div>
          <motion.div
            initial={{ y: 22, opacity: 0 }}
            whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true, margin: '-100px' }}
            transition={{ duration: 0.5, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="hidden min-h-[56px] flex-wrap items-center gap-4 rounded-2xl border border-[#d6a15f]/55 bg-[#21170f]/70 px-5 py-3 shadow-[inset_0_1px_0_rgba(214,161,95,0.14),0_18px_55px_rgba(0,0,0,0.26)] backdrop-blur-xl sm:flex"
          >
            <span className="inline-flex items-center gap-2 text-[15px] font-extrabold uppercase tracking-[0.14em] text-[#d8d0c4]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#d6a15f]" />
              свободно
            </span>
            <span className="inline-flex items-center gap-2 text-[15px] font-extrabold uppercase tracking-[0.14em] text-[#8f857a]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#3a3026]" />
              занято
            </span>
            <span className="inline-flex items-center gap-2 text-[15px] font-extrabold uppercase tracking-[0.14em] text-[#bfa06d]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#6b4523]" />
              уборка 30 мин
            </span>
            <span className="inline-flex items-center gap-2 text-[15px] font-extrabold uppercase tracking-[0.14em] text-[#b9a58a]">
              <span className="h-2.5 w-2.5 rounded-full border border-[#d6a15f]/65 bg-[#2c241c]" />
              недоступно
            </span>
          </motion.div>
        </div>

          <motion.div
            initial={{ y: 28, opacity: 0 }}
            whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true, margin: '-100px' }}
            transition={{ duration: 0.58, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            ref={calendarPanelRef}
            className="schedule-calendar-panel rounded-2xl border border-[#d6a15f]/75 p-5 shadow-[0_20px_70px_rgba(0,0,0,0.24)] sm:p-6 lg:p-7"
          >
            <div ref={calendarContentRef} className="flow-root">
            <div className="hidden">
              <div>
                <div className="text-[13px] font-extrabold uppercase tracking-[0.18em] text-[#d6a15f]">Ближайшие 7 дней</div>
                <div className="mt-2 text-2xl font-extrabold text-[#f4eee4] sm:text-3xl">{selectedDay ? selectedDay.label : 'Расписание'}</div>
                {selectedBath && (
                  <div className="mt-2 text-sm font-bold uppercase tracking-[0.16em] text-[#bfa06d]">{selectedBath.title}</div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[14px] font-bold text-[#b9aea0] sm:hidden">
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#d6a15f]" />
                  свободно
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#3a3026]" />
                  занято
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#6b4523]" />
                  уборка 30 мин
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full border border-[#d6a15f]/65 bg-[#2c241c]" />
                  недоступно
                </span>
              </div>
              <div className="inline-flex w-fit min-h-[48px] items-center rounded-xl border border-[#d6a15f]/75 bg-[#21170f]/70 px-4 text-[13px] font-extrabold uppercase tracking-[0.14em] text-[#d6a15f]">
                {status === 'loading' ? 'Обновляем расписание' : 'Расписание недоступно'}
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
            {status === 'loading' && (
              <motion.div
                key="schedule-loading"
                initial={{ opacity: 0, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } }}
                exit={{ opacity: 0, y: -10, transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } }}
                className="grid min-h-[500px] place-items-center text-center lg:min-h-[530px]"
              >
                <div className="bath-loader" role="status" aria-live="polite">
                  <BathHouseMark />
                  <div className="bath-loader__label">Загружаем расписание</div>
                  <span className="site-preloader__bar" aria-hidden="true">
                    <span />
                  </span>
                </div>
              </motion.div>
            )}

            {status === 'error' && (
              <motion.div
                key="schedule-error"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                className="grid min-h-[520px] place-items-center text-center lg:min-h-[555px]"
              >
                <div className="max-w-sm">
                  <div className="text-2xl font-extrabold text-[#f4eee4]">Расписание скоро появится</div>
                  <p className="mt-4 text-base font-semibold leading-7 text-[#b9aea0]">{message}</p>
                  <button
                    type="button"
                    onClick={() => setReloadKey((value) => value + 1)}
                    className="mt-6 inline-flex min-h-[46px] items-center justify-center rounded-lg border border-[#d6a15f] bg-[#d6a15f] px-5 text-[13px] font-extrabold uppercase tracking-[0.12em] text-[#15110d] transition hover:-translate-y-0.5"
                  >
                    Попробовать еще раз
                  </button>
                </div>
              </motion.div>
            )}

            {status === 'ready' && selectedDay && (
              <motion.div
                key="schedule-ready"
                variants={READY_VARIANTS}
                initial="hidden"
                animate="show"
                exit={{ opacity: 0, y: -10, transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } }}
                className="relative"
              >
                <motion.div variants={READY_ITEM} className="mt-1 grid gap-3 sm:mt-2 sm:grid-cols-3 lg:mt-1">
                  {baths.map((bath) => {
                    const isActive = bath.id === selectedBath?.id;

                    return (
                      <button
                        key={bath.id}
                        type="button"
                        onClick={() => {
                          setSelectedBathId(bath.id);
                          setSelectedDate((currentDate) =>
                            bath.days.slice(0, displayedDayCount).some((day) => day.date === currentDate)
                              ? currentDate
                              : bath.days[0]?.date ?? '',
                          );
                        }}
                        className={`flex h-[68px] items-center justify-center rounded-xl border px-5 text-center transition duration-300 ease-out ${
                          isActive
                            ? '-translate-y-0.5 border-[#d6a15f]/90 bg-[#d6a15f] text-[#15110d] shadow-[0_14px_34px_rgba(214,161,95,0.22)]'
                            : 'border-[#d6a15f]/55 bg-[#21170f]/45 text-[#f4eee4] hover:-translate-y-0.5 hover:border-[#d6a15f]/80'
                        }`}
                      >
                        <span className="block text-[22px] font-extrabold leading-tight">{bath.title}</span>
                      </button>
                    );
                  })}
                </motion.div>

                <motion.div variants={READY_ITEM} className="mt-6 grid min-w-0 grid-cols-[34px_minmax(0,1fr)_34px] items-start gap-x-1.5 gap-y-2.5 sm:grid-cols-[58px_minmax(0,1fr)_58px_66px] sm:gap-3">
                  <button
                    type="button"
                    aria-label={isMonthExpanded ? 'Предыдущий месяц' : 'Предыдущие 7 дней'}
                    onClick={() => {
                      if (canGoBack) {
                        setWeekStart((current) => {
                          const previous = isMonthExpanded ? moveToMonth(current, -1) : addDaysIso(current, -VISIBLE_DAYS);
                          return previous < currentDate ? currentDate : previous;
                        });
                      }
                    }}
                    disabled={!canGoBack}
                    aria-disabled={!canGoBack}
                    className={`row-start-2 my-1 flex h-[80px] min-h-[80px] items-center justify-center rounded-lg border text-2xl font-extrabold leading-none transition sm:row-auto sm:my-0 sm:h-[74px] sm:min-h-[74px] ${
                      canGoBack
                        ? 'border-[#d6a15f]/55 bg-[#21170f]/45 text-[#d6a15f] hover:border-[#d6a15f]/80 hover:bg-[#d6a15f] hover:text-[#15110d]'
                        : 'pointer-events-none border-[#d6a15f]/18 bg-[#17110c]/35 text-[#5f5448]'
                    }`}
                  >
                    <ArrowIcon className="h-10 w-10" direction="left" />
                  </button>
                  <div
                    ref={attachDateStrip}
                    onScroll={measureStrip}
                    className={`schedule-date-strip scrollbar-none row-start-2 min-w-0 sm:row-auto ${
                      isMonthExpanded
                        ? 'schedule-date-strip--expanded grid grid-cols-3 gap-1.5 overflow-visible py-1 sm:grid-cols-3 sm:gap-2 sm:py-0 md:grid-cols-4 lg:grid-cols-7'
                        : 'flex snap-x gap-1.5 overflow-x-auto py-1 sm:grid sm:grid-cols-2 sm:gap-2 sm:overflow-visible sm:py-0 md:grid-cols-4 lg:grid-cols-7'
                    }`}
                  >
                    <AnimatePresence initial={false} mode="popLayout">
                    {Array.from({ length: expandedLeadingDays }, (_, index) => (
                      <motion.div key={`leading-day-${index}`} layout="position" transition={LAYOUT_MOTION} aria-hidden="true" />
                    ))}
                    {visibleDays.map((day) => {
                      const isActive = day.date === selectedDay.date;
                      const [dayNumber, ...dayMonthParts] = day.label.split(' ');

                      return (
                        <motion.div
                          key={day.date}
                          layout="position"
                          initial={{ opacity: 0, y: -10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, transition: { duration: 0.2 } }}
                          transition={LAYOUT_MOTION}
                          className={`flex snap-start ${isMonthExpanded ? 'min-w-0' : 'sm:min-w-0'}`}
                        >
                        <button
                          type="button"
                          onClick={() => setSelectedDate(day.date)}
                          className={`schedule-date-button${isActive ? ' schedule-date-button--active' : ''} w-full rounded-lg border px-3 py-3 text-left transition duration-300 ease-out sm:px-4 sm:py-3.5 ${
                            isMonthExpanded ? 'min-w-0' : 'min-w-[92px] sm:min-w-0'
                          } ${
                            isActive
                              ? '-translate-y-0.5 border-[#d6a15f]/80 bg-[#d6a15f] text-[#15110d] shadow-[0_14px_34px_rgba(214,161,95,0.22)]'
                              : 'border-[#d6a15f]/55 bg-[#21170f]/45 text-[#f4eee4] hover:-translate-y-0.5 hover:border-[#d6a15f]/80'
                          }`}
                        >
                          <span className="block text-[12px] font-extrabold uppercase tracking-[0.14em] opacity-75 sm:text-[13px]">{day.weekday}</span>
                          <span className="mt-1 block text-[18px] font-extrabold leading-none sm:text-[20px]">
                            <span>{dayNumber}</span>
                            {dayMonthParts.length > 0 && <span className="schedule-date-month"> {dayMonthParts.join(' ')}</span>}
                          </span>
                        </button>
                        </motion.div>
                      );
                    })}
                    </AnimatePresence>
                  </div>
                  <button
                    type="button"
                    aria-label={isMonthExpanded ? 'Следующий месяц' : 'Следующие 7 дней'}
                    onClick={() => {
                      if (canGoForward) {
                        setWeekStart((current) => (isMonthExpanded ? moveToMonth(current, 1) : addDaysIso(current, VISIBLE_DAYS)));
                      }
                    }}
                    disabled={!canGoForward}
                    aria-disabled={!canGoForward}
                    className={`row-start-2 my-1 flex h-[80px] min-h-[80px] items-center justify-center rounded-lg border text-2xl font-extrabold leading-none transition sm:row-auto sm:my-0 sm:h-[74px] sm:min-h-[74px] ${
                      canGoForward
                        ? 'border-[#d6a15f]/55 bg-[#21170f]/45 text-[#d6a15f] hover:border-[#d6a15f]/80 hover:bg-[#d6a15f] hover:text-[#15110d]'
                        : 'pointer-events-none border-[#d6a15f]/18 bg-[#17110c]/35 text-[#5f5448]'
                    }`}
                  >
                    <ArrowIcon className="h-10 w-10" />
                  </button>
                  {!isMonthExpanded && stripScroll.size < 0.98 ? (
                    <div aria-hidden="true" className="relative col-start-2 row-start-3 mx-auto h-[3px] w-16 overflow-hidden rounded-full bg-[#d6a15f]/15 sm:hidden">
                      <span
                        className="absolute inset-y-0 rounded-full bg-[#d6a15f]/60 transition-[left] duration-150 ease-out"
                        style={{ left: `${stripScroll.start * 100}%`, width: `${stripScroll.size * 100}%` }}
                      />
                    </div>
                  ) : null}
                  <button
                    type="button"
                    aria-label={isMonthExpanded ? 'Свернуть календарь месяца' : 'Показать весь месяц'}
                    aria-expanded={isMonthExpanded}
                    disabled={isLoadingSchedule || (!hasHiddenMonthDays && !isMonthExpanded)}
                    onClick={() => {
                      if (isMonthExpanded && !days.slice(0, VISIBLE_DAYS).some((day) => day.date === selectedDate)) {
                        setSelectedDate(days[0]?.date ?? '');
                      }
                      setIsMonthExpanded((value) => !value);
                    }}
                    className={`col-span-3 row-start-1 flex h-[66px] min-h-[66px] w-full items-center justify-center rounded-lg border p-0 font-bold leading-none shadow-[0_16px_40px_rgba(0,0,0,0.34)] transition sm:col-span-1 sm:row-auto sm:h-[74px] sm:min-h-[74px] ${
                      isMonthExpanded
                        ? 'border-[#d6a15f] bg-[#d6a15f] text-[#15110d]'
                        : 'border-[#d6a15f]/35 bg-[#21170f]/75 text-[#f4eee4] hover:border-[#d6a15f]/80 hover:bg-[#d6a15f] hover:text-[#15110d]'
                    } disabled:pointer-events-none disabled:opacity-35`}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true" className="block h-10 w-10 shrink-0 fill-none stroke-current sm:h-11 sm:w-11">
                      <path d="M7 3v3M17 3v3M4.5 9h15M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01M16 17h.01" strokeWidth="2.4" strokeLinecap="round" />
                    </svg>
                    <span className="ml-3 text-[13px] font-extrabold uppercase tracking-[0.1em] sm:hidden">
                      {isMonthExpanded ? 'Свернуть календарь' : 'Показать весь месяц'}
                    </span>
                  </button>
                </motion.div>

                <AnimatePresence initial={false}>
                {selectedStartTime && selectedSlot?.available && (
                  <SelectedTimePanel key="selected-time-panel" panelRef={selectedTimePanelRef}>
                    <span className="pointer-events-none absolute inset-0 rounded-xl border border-[#d6a15f]/55" />
                    <div className="p-5 sm:p-6">
                    <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
                      <div className="shrink-0">
                        <div className="text-[16px] font-extrabold uppercase tracking-[0.16em] text-[#d6a15f] sm:text-[18px]">Выбранный промежуток</div>
                        <div className="mt-2 text-3xl font-extrabold text-[#f4eee4] sm:text-[34px]">
                          {selectedStartTime}
                          {selectedEndTime ? `-${selectedEndTime}` : ''}
                        </div>
                        <div className="mt-2 text-lg font-bold text-[#b9aea0] sm:text-xl">{selectedBath?.title}</div>
                      </div>

                      <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-start sm:gap-3 sm:pl-3 lg:pl-6">
                        {durationOptions.map((service) => {
                          const isActive = service.durationMinutes === selectedService?.durationMinutes;

                          return (
                            <button
                              key={service.serviceId}
                              type="button"
                              onClick={() => setSelectedDurationMinutes(service.durationMinutes)}
                              className={`min-w-0 rounded-lg border px-1.5 py-2 text-[11px] font-extrabold uppercase tracking-[0.04em] transition sm:w-auto sm:shrink-0 sm:px-5 sm:py-2.5 sm:text-[14px] sm:tracking-[0.1em] ${
                                isActive
                                  ? 'border-[#d6a15f] bg-[#d6a15f] text-[#15110d]'
                                  : 'border-[#d6a15f]/45 bg-[#15110d]/70 text-[#f4eee4] hover:border-[#d6a15f]/80'
                              }`}
                            >
                              <span className="inline-block whitespace-nowrap sm:scale-[1.1]">{service.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="text-base font-semibold leading-7 text-[#8f857a]">
                        <span className="block origin-left scale-[1.08] transform-gpu">
                          {durationOptions.length
                            ? 'Виджет откроется уже с выбранной баней, датой, временем и длительностью.'
                            : 'Для этого старта нет подходящей длительности в виджете.'}
                        </span>
                      </div>
                      {selectedService && (
                        <a
                          ref={magneticRef}
                          href={selectedBookingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="schedule-selected-book-button inline-flex min-h-[54px] items-center justify-center rounded-xl border border-[#d6a15f] bg-[#d6a15f] px-6 text-[14px] font-extrabold uppercase tracking-[0.12em] text-[#15110d] transition duration-300 ease-out hover:-translate-y-0.5 hover:border-[#e5b374] hover:bg-[#e5b374] sm:px-7 sm:text-[15px]"
                        >
                          <span className="inline-block origin-center scale-[1.12] transform-gpu">Забронировать</span>
                        </a>
                      )}
                    </div>
                    </div>
                  </SelectedTimePanel>
                )}
                </AnimatePresence>

                <motion.div layout="position" transition={LAYOUT_MOTION} className="mt-7 grid gap-8 xl:grid-cols-4 xl:gap-8 2xl:gap-9">
                  {SLOT_GROUPS.map((group) => {
                    const slots = selectedSlots.filter((slot) => isInRange(slot.time, group.from, group.to));

                    return (
                      <motion.div key={group.id} variants={READY_ITEM}>
                        <div className="mb-4 flex items-center justify-between">
                          <h3 className="font-sans text-[20px] font-extrabold leading-none text-[#f4eee4] sm:text-[21px]">{group.title}</h3>
                          <span className="text-[15px] font-extrabold uppercase tracking-[0.06em] text-[#bfa06d] sm:text-[17px] sm:tracking-[0.08em]">
                            {group.from}-{group.to}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-3">
                          {slots.map((slot) => {
                            const isPastSlot = isPastSlotTime(selectedDay.date, slot.time, currentDate, currentMinutes);
                            const isSelected = !isPastSlot && selectedStartTime === slot.time;
                            const isShortFree = !isPastSlot && slot.available && slot.canStartBooking === false;
                            const isBookable = !isPastSlot && slot.available && !isShortFree;

                            const slotToneClass = isSelected
                              ? 'schedule-slot--selected'
                              : isPastSlot
                                ? 'schedule-slot--past'
                                : isBookable
                                  ? 'schedule-slot--free'
                                  : isShortFree
                                    ? 'schedule-slot--unavailable'
                                    : slot.status === 'cleaning'
                                      ? 'schedule-slot--cleaning'
                                      : 'schedule-slot--busy';

                            return (
                            <button
                              key={slot.time}
                              type="button"
                              onClick={() => {
                                if (isBookable) {
                                  setSelectedStartTime((currentTime) => (currentTime === slot.time ? '' : slot.time));
                                }
                              }}
                              disabled={!isBookable}
                              aria-disabled={!isBookable}
                              className={`schedule-slot ${slotToneClass} group relative flex min-h-[60px] flex-col items-center rounded-lg border px-2.5 py-2.5 transition duration-300 ease-out sm:min-h-[64px] sm:px-4 ${
                                isSelected
                                  ? '-translate-y-0.5 border-[#d6a15f] bg-[#d6a15f] text-[#15110d] shadow-[0_14px_34px_rgba(214,161,95,0.18)]'
                                  : isPastSlot
                                  ? 'pointer-events-none border-[#d6a15f]/12 bg-[#0c0a08]/55 text-[#5f574f] opacity-55'
                                  : isBookable
                                  ? 'border-[#78a978]/55 bg-[#17301d]/45 text-[#b9d9b9] hover:-translate-y-0.5 hover:border-[#9bc29b] hover:bg-[#234029]/65'
                                  : isShortFree
                                  ? 'pointer-events-none border-[#d6a15f]/20 bg-[#17110c]/60 text-[#756b61]'
                                  : slot.status === 'cleaning'
                                  ? 'pointer-events-none border-[#d98a4a]/45 bg-[#4a2c16]/35 text-[#e9a66e]'
                                  : 'pointer-events-none border-[#d6a15f]/20 bg-[#17110c]/60 text-[#756b61]'
                              }`}
                            >
                              <span className="block text-[18px] font-extrabold leading-none sm:text-[20px]">
                                {slot.time}
                              </span>
                              {!isPastSlot && (
                                <span
                                  className={`schedule-slot-status${isBookable && !isSelected ? ' schedule-slot-status--free' : ''}${isShortFree ? ' schedule-slot-status--unavailable' : ''} mt-2 block w-full text-center text-[13px] font-extrabold uppercase tracking-[0.04em] sm:text-[12px] sm:tracking-[0.06em]`}
                                >
                                  {isSelected ? 'выбрано' : isBookable ? 'свободно' : isShortFree ? 'недоступно' : slot.status === 'cleaning' ? 'уборка' : 'занято'}
                                </span>
                              )}
                            </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    );
                  })}
                </motion.div>
              </motion.div>
            )}
            </AnimatePresence>
            </div>
          </motion.div>
          {calendarNote ? (
            <motion.p
              initial={{ y: 10, opacity: 0 }}
              whileInView={{ y: 0, opacity: 1 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="schedule-calendar-note mx-auto mt-5 min-h-[62px] w-full max-w-full rounded-lg border border-[#d6a15f]/45 bg-[#15110d] px-6 py-4 text-center text-[20px] font-extrabold leading-8 text-[#f4eee4] shadow-[0_14px_38px_rgba(0,0,0,0.18)] sm:min-h-[70px] sm:w-fit sm:px-8 sm:py-4 sm:text-[23px]"
            >
              {calendarNote}
            </motion.p>
          ) : null}
      </div>
    </section>
  );
}
