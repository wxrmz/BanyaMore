import { randomUUID } from 'node:crypto';
import { isValidIsoDate } from './adminDateRange.ts';
import { claimPublications } from './clientContent.ts';
import { deliver } from './clientNotifications.ts';
import { canReceive, changeWatches, listSubscribers, SubscriberInputError, type Subscriber, type Watch } from './clientSubscribers.ts';
import { addDaysIso, BATH_NAMES, isBathId, timeToMinutes } from './freeWindows.ts';
import { vladivostokDate } from './vladivostokTime.ts';
import { bathIntervalFree, recordsAround } from './yclientsAvailability.ts';

export async function announcePosts(send = deliver) {
  for (const post of await claimPublications()) {
    const category = ({ event: 'events', news: 'news', offer: 'offers' } as const)[post.type];
    const recipients = (await listSubscribers()).filter(s => canReceive(s, category));
    if (recipients.length) await send({
      nid: randomUUID(), title: post.title, body: post.body, image: post.image,
      url: '/app#post-' + post.id, tag: 'post-' + post.id, category, source: 'auto', recipients, meta: { postId: post.id },
    });
  }
}

const duration = (w: Watch) => (timeToMinutes(w.to) - timeToMinutes(w.from) + 1440) % 1440;
const startOf = (w: Watch) => Date.parse(w.date + 'T' + w.from + ':00+10:00');
export function watchOf({bath, date, from, to}: Record<string, unknown>): Watch {
  const valid = (t: unknown): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):(00|30)$/.test(t);
  if (!isBathId(bath) || typeof date !== 'string' || !isValidIsoDate(date) || !valid(from) || !valid(to))
    throw new SubscriberInputError('Выберите баню, дату и время с шагом 30 минут.');
  const watch = { bath, date, from, to, key: [bath, date, from, to].join(':') };
  if (startOf(watch) <= Date.now() || date > addDaysIso(vladivostokDate(), 365))
    throw new SubscriberInputError('Выберите будущее время в пределах года.');
  if (duration(watch) > 600) throw new SubscriberInputError('Максимальный тариф — десять часов.');
  if (duration(watch) < 120)
    throw new SubscriberInputError('Минимальная аренда — два часа.');
  return watch;
}

const intervalFree = (w: Watch, load = recordsAround) => {
  const start = startOf(w);
  return bathIntervalFree(w.bath, w.date, start, start + (duration(w) + 30) * 60_000, load);
};

export async function editWatch(subscriber: Subscriber, body: Record<string, unknown>) {
  if (!canReceive(subscriber, 'windows')) throw new SubscriberInputError('Включите уведомления о свободных окнах.');
  const watch = body.remove ? null : watchOf(body);
  if (watch && await intervalFree(watch))
    throw new SubscriberInputError('Это время уже свободно. Можно бронировать.');
  return changeWatches(subscriber.ref, list => {
    const active = list.filter(w => startOf(w) > Date.now() && w.key !== body.remove);
    if (!watch || active.some(w => w.key === watch.key)) return active;
    if (active.length >= 10) throw new SubscriberInputError('Можно отслеживать до десяти интервалов.');
    return [...active, watch];
  });
}

export async function runWatches(send = deliver) {
  const checks = new Map<string, Promise<boolean>>();
  const byDate = new Map<string, ReturnType<typeof recordsAround>>();
  const load = (date: string) => {
    if (!byDate.has(date)) byDate.set(date, recordsAround(date));
    return byDate.get(date)!;
  };
  for (const subscriber of await listSubscribers()) {
    if (!canReceive(subscriber, 'windows')) continue;
    for (const w of subscriber.watches ?? []) {
      if (startOf(w) > Date.now()) {
        if (!checks.has(w.key)) checks.set(w.key, intervalFree(w, load));
        const free = await checks.get(w.key)!.catch((error) => {
          console.error('[client-watch] check failed:', error instanceof Error ? error.message : 'unknown error');
          return false;
        });
        if (!free) continue;
      }
      let claimed = false;
      const recipient = await changeWatches(subscriber.ref, list => {
        claimed = list.some(item => item.key === w.key);
        return list.filter(item => item.key !== w.key);
      });
      if (!recipient || !claimed || startOf(w) <= Date.now()) continue;
      const date = w.date.split('-').reverse().join('.');
      await send({ nid: randomUUID(), title: 'Освободилось выбранное время',
        body: BATH_NAMES[w.bath] + ' · ' + date + ' · ' + w.from + '–' + w.to + (w.to < w.from ? ' следующего дня' : ''),
        url: '/app?window=' + w.bath + ':' + w.date + ':' + w.from,
        category: 'windows', source: 'auto', recipients: [recipient], tag: 'watch-' + w.key });
    }
  }
}
