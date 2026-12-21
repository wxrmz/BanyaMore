import { minutesToTime, timeToMinutes } from './freeWindows.ts';

export type AvailabilitySlot = {
  time: string;
  available?: boolean;
  canStartBooking?: boolean;
  status?: 'free' | 'busy' | 'cleaning';
};

export type AvailabilityBath = {
  title: string;
  days?: Array<{ date: string; slots?: AvailabilitySlot[]; carryoverEndMinutes?: number | null }>;
};

const isFreeSlot = (slot: AvailabilitySlot) => slot.status === 'free' || slot.available === true;

function nextFreeRun(bath: AvailabilityBath, date: string) {
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const slots = bath.days?.find((item) => item.date === next)?.slots;
  if (!slots?.length) return null;
  const sorted = [...slots].sort((left, right) => left.time.localeCompare(right.time));
  if (sorted[0].time !== '00:00') return 0;
  const busy = sorted.findIndex((slot) => !isFreeSlot(slot));
  return busy === -1 ? sorted.length : busy;
}

export function freeWindowsCopyText(baths: AvailabilityBath[], date: string) {
  return `Свободные окна на ${date.split('-').reverse().join('.')}\n\n${buildFreeWindowsFromAvailability(baths, date)}`;
}

export function buildFreeWindowsFromAvailability(baths: AvailabilityBath[], date: string) {
  return baths.map((bath) => {
    const day = bath.days?.find((item) => item.date === date);
    const slots = [...(day?.slots ?? [])]
      .sort((left, right) => left.time.localeCompare(right.time));
    const runs: AvailabilitySlot[][] = [];
    let current: AvailabilitySlot[] = [];

    slots.forEach((slot) => {
      const isFree = slot.status === 'free' || slot.available === true;
      if (isFree) {
        current.push(slot);
        return;
      }
      if (current.length) runs.push(current);
      current = [];
    });
    if (current.length) runs.push(current);

    const visibleRuns = runs.filter((run) => run.some((slot) => slot.time !== '23:30'));
    if (!visibleRuns.length) return `${bath.title}\nСвободных окон нет`;

    const lines = visibleRuns.map((run, index) => {
      const slotStart = timeToMinutes(run[0].time);
      const carryoverEnd = day?.carryoverEndMinutes;
      const start = index === 0 && carryoverEnd != null &&
        carryoverEnd <= slotStart && slotStart - carryoverEnd < 30
        ? minutesToTime(carryoverEnd)
        : run[0].time;
      const last = run[run.length - 1];
      const endsAtDayBoundary = last.time === slots[slots.length - 1]?.time;
      if (endsAtDayBoundary) {
        if (start === '00:00' && slots[0]?.time === '00:00' && last.time === '23:30') return 'полностью свободна';
        const freeAfterMidnight = nextFreeRun(bath, date);
        if (freeAfterMidnight === null || freeAfterMidnight >= 2) return `с ${start}`;
        if (freeAfterMidnight === 1) return `с ${start} до 24:00`;
      }
      const end = timeToMinutes(last.time);
      if (end <= timeToMinutes(start)) return '';
      return `с ${start} до ${minutesToTime(end)}`;
    }).filter(Boolean);
    if (!lines.length) return `${bath.title}\nСвободных окон нет`;
    return `${bath.title}\n${lines.join('\n')}`;
  }).join('\n\n');
}
