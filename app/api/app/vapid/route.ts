import { appJson, guardPublic } from '@/lib/clientApi';
import { getVapidPublicKey } from '@/lib/push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const blocked = guardPublic(request);
  if (blocked) return blocked;
  try {
    return appJson({ ok: true, publicKey: await getVapidPublicKey() });
  } catch {
    return appJson({ ok: false, message: 'Уведомления временно недоступны.' }, 503);
  }
}
