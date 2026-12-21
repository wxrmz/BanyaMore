import { requireSession } from '@/lib/adminAuth';
import { appJson, readBody } from '@/lib/clientApi';
import { getWindowSettings, loadCurrentWindows, saveWindowSettings, sendWindowManually, WindowSettingsError } from '@/lib/clientWindows';
import { BATH_IDS } from '@/lib/freeWindows';
import { listNotifications } from '@/lib/notificationLog';
import { clickCounts } from '@/lib/clientNotifications';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: ['owner'] });
  if (guard.response) return guard.response;
  const settings = await getWindowSettings();
  let windows: unknown[] | null = null;
  try {
    windows = (await loadCurrentWindows({ ...settings, baths: [...BATH_IDS] })).windows;
  } catch {
    windows = null;
  }
  const [log, clicks] = await Promise.all([listNotifications({ audience: 'client', limit: 1_000 }), clickCounts()]);
  const history = log.filter((entry) => entry.category === 'windows').slice(0, 200).map((entry) => {
    const nid = typeof entry.meta?.nid === 'string' ? entry.meta.nid : '';
    return { ...entry, clicks: clicks[nid]?.total ?? 0 };
  });
  return appJson({ ok: true, settings, windows, history });
}

export async function PUT(request: Request) {
  const guard = await requireSession(request, { roles: ['owner'] });
  if (guard.response) return guard.response;
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  try {
    return appJson({ ok: true, settings: await saveWindowSettings(parsed.body) });
  } catch (error) {
    if (error instanceof WindowSettingsError) return appJson({ ok: false, message: error.message }, 400);
    return appJson({ ok: false, message: 'Не удалось сохранить.' }, 500);
  }
}

export async function POST(request: Request) {
  const guard = await requireSession(request, { roles: ['owner'] });
  if (guard.response) return guard.response;
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  try {
    const result = await sendWindowManually(typeof parsed.body.key === 'string' ? parsed.body.key : '');
    return result.ok ? appJson(result) : appJson(result, 409);
  } catch {
    return appJson({ ok: false, message: 'YCLIENTS временно недоступен, попробуйте позже.' }, 502);
  }
}
