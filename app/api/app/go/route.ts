import { getClientRateLimitKey } from '@/lib/clientIp';
import { createRateLimiter } from '@/lib/rateLimit';
import { findClientNotification, recordClick, sanitizeRedirectPath, verifiedClickRef } from '@/lib/clientNotifications';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const clickLimit = createRateLimiter({ limit: 30, windowMs: 60_000 });

export async function GET(request: Request) {
  const url = new URL(request.url);
  const nid = (url.searchParams.get('n') ?? '').slice(0, 64);
  const ref = url.searchParams.get('s');
  let target = '/app';
  const verified = nid ? await verifiedClickRef(nid, ref).catch(() => null) : null;
  if (verified) target = '/app?notification=' + encodeURIComponent(nid) + '#notifications';
  const entry = nid ? await findClientNotification(nid) : null;
  if (entry) {
    if (!verified) target = sanitizeRedirectPath(entry.url);

    if (verified && clickLimit(getClientRateLimitKey(request)) === 0) await recordClick(nid, verified).catch(() => undefined);
  }
  return new Response(null, { status: 303, headers: { Location: target, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
