import { requireSession } from '@/lib/adminAuth';
import { appJson, readBody } from '@/lib/clientApi';
import { clickCounts, createManualNotification, listManualNotifications, NotificationInputError } from '@/lib/clientNotifications';
import { listNotifications } from '@/lib/notificationLog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: ['owner', 'admin'] });
  if (guard.response) return guard.response;
  const [items, log, clicks] = await Promise.all([listManualNotifications(), listNotifications({ audience: 'client', limit: 300 }), clickCounts()]);
  const history = log.map((entry) => {
    const nid = typeof entry.meta?.nid === 'string' ? entry.meta.nid : '';
    return { ...entry, clicks: clicks[nid]?.total ?? 0, uniqueClicks: clicks[nid]?.unique ?? 0 };
  });
  return appJson({ ok: true, items: items.slice(0, 300), history });
}

export async function POST(request: Request) {
  const guard = await requireSession(request, { roles: ['owner', 'admin'] });
  if (guard.response) return guard.response;
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  try {
    return appJson({ ok: true, item: await createManualNotification(parsed.body, guard.session.login) }, 201);
  } catch (error) {
    if (error instanceof NotificationInputError) return appJson({ ok: false, message: error.message }, 400);
    console.error('Client notification create failed.');
    return appJson({ ok: false, message: 'Не удалось сохранить.' }, 500);
  }
}
