import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { readBody } from '@/lib/clientApi';
import { getVapidPublicKey, isValidSubscription } from '@/lib/push';
import { subscribeWorker, unsubscribeWorker } from '@/lib/workerSubscriptions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: ['worker', 'admin', 'owner', 'director'] });
  if (guard.response) return guard.response;

  try {
    return NextResponse.json({ ok: true, publicKey: await getVapidPublicKey() });
  } catch {
    console.error('VAPID keys unavailable.');
    return NextResponse.json({ ok: false, message: 'Уведомления временно недоступны.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const guard = await requireSession(request, { roles: ['worker', 'admin', 'owner', 'director'] });
  if (guard.response) return guard.response;
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  const { body } = parsed;
  if (!isValidSubscription(body.subscription) || !(guard.session.workerId || guard.session.role !== 'worker')) {
    return NextResponse.json({ ok: false, message: 'Некорректная подписка.' }, { status: 400 });
  }

  await subscribeWorker(guard.session.workerId ?? `admin:${guard.session.login}`, body.subscription, request.headers.get('user-agent'));
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const guard = await requireSession(request, { roles: ['worker', 'admin', 'owner', 'director'] });
  if (guard.response) return guard.response;
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  const { body } = parsed;
  if (typeof body.endpoint !== 'string' || body.endpoint.length > 2048 || !(guard.session.workerId || guard.session.role !== 'worker')) {
    return NextResponse.json({ ok: false, message: 'Некорректные данные.' }, { status: 400 });
  }

  await unsubscribeWorker(body.endpoint, guard.session.workerId ?? `admin:${guard.session.login}`);
  return NextResponse.json({ ok: true });
}
