const MINUTE = 60_000;
const ZONE = 'Asia/Vladivostok';
const clock = new Intl.DateTimeFormat('ru-RU', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayMonth = new Intl.DateTimeFormat('ru-RU', { timeZone: ZONE, day: '2-digit', month: '2-digit' });

export const duration = (minutes: number) =>
  minutes < 60 ? `${minutes} мин` : `${Math.floor(minutes / 60)} ч${minutes % 60 ? ` ${minutes % 60} мин` : ''}`;

export function cleaningInterval(startMs: number, requiredMinutes: number, now: number) {
  const endMs = startMs + requiredMinutes * MINUTE;
  const [startDay, endDay, today] = [startMs, endMs, now].map((ms) => dayMonth.format(ms));
  const start = clock.format(startMs);
  const end = clock.format(endMs);
  if (startDay !== endDay) return `${startDay} ${start}–${endDay} ${end}`;
  return `${startDay === today ? '' : `${startDay} `}${start}–${end}`;
}

export function cleaningCountdown(startMs: number, status: string, now: number) {
  if (status === 'done') return '';
  if (status === 'in_progress') return 'идёт';
  const left = Math.ceil((startMs - now) / MINUTE);
  if (left > 0) return `до начала ${duration(left)}`;
  const ago = Math.floor((now - startMs) / MINUTE);
  return ago < 1 ? 'пора начинать' : `начало было ${duration(ago)} назад`;
}

export const cleaningLine = (startMs: number, requiredMinutes: number, status: string, now: number, withDate = true) => {
  const countdown = cleaningCountdown(startMs, status, now);
  const interval = withDate ? cleaningInterval(startMs, requiredMinutes, now)
    : `${clock.format(startMs)}–${clock.format(startMs + requiredMinutes * MINUTE)}`;
  return `уборка ${interval}${countdown ? `, ${countdown}` : ''}`;
};

export const cleaningDate = (startMs: number) => dayMonth.format(startMs);

export type CleaningPhase = 'upcoming' | 'current' | 'past';

export function cleaningPhase(bookingEndMs: number, requiredMinutes: number, now: number): CleaningPhase {
  if (now < bookingEndMs) return 'upcoming';
  return now < bookingEndMs + requiredMinutes * MINUTE ? 'current' : 'past';
}

export const isCleaningActive = (bookingEndMs: number, requiredMinutes: number, now: number) =>
  now < bookingEndMs + requiredMinutes * MINUTE;
