import { requireSession } from '@/lib/adminAuth';
import { appJson } from '@/lib/clientApi';
import { clickCounts } from '@/lib/clientNotifications';
import { canReceive, CATEGORIES, listSubscribers } from '@/lib/clientSubscribers';
import { listNotifications } from '@/lib/notificationLog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: ['owner'] });
  if (guard.response) return guard.response;
  const [subscribers, log, clicks] = await Promise.all([listSubscribers(), listNotifications({ audience: 'client', limit: 5_000 }), clickCounts()]);
  const active = subscribers.filter((subscriber) => !subscriber.disabled && subscriber.subscription);
  const clickValues = Object.values(clicks);
  return appJson({
    ok: true,
    users: subscribers.length,
    disabled: subscribers.filter((subscriber) => subscriber.disabled).length,
    active: active.length,
    byCategory: Object.fromEntries(CATEGORIES.map((category) => [category, subscribers.filter((subscriber) => canReceive(subscriber, category)).length])),
    notifications: log.length,
    bySource: {
      auto: log.filter((entry) => entry.source === 'auto').length,
      manual: log.filter((entry) => entry.source === 'manual').length,
      scheduled: log.filter((entry) => entry.source === 'scheduled').length,
    },
    delivered: log.reduce((sum, entry) => sum + entry.sent, 0),
    failed: log.reduce((sum, entry) => sum + entry.failed, 0),
    clicks: clickValues.reduce((sum, item) => sum + item.total, 0),
    uniqueClicks: clickValues.reduce((sum, item) => sum + item.unique, 0),
    bookingsAfterNotification: null,
  });
}
