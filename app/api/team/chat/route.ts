import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { readBody } from '@/lib/clientApi';
import { createRateLimiter } from '@/lib/rateLimit';
import { addChatMessage, ChatInputError, chatForViewer, chatRecipients, chatRoleBadge, findStaff, listChatMessages } from '@/lib/teamChat';
import { listStaff, notifyKeys } from '@/lib/workerPush';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROLES = ['admin', 'owner', 'director', 'worker'] as const;
const postLimiter = createRateLimiter({ limit: 20, windowMs: 60_000 });
const NO_STORE = { 'Cache-Control': 'no-store' };

const fail = (message: string, status: number) => NextResponse.json({ ok: false, message }, { status, headers: NO_STORE });

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: [...ROLES] });
  if (guard.response) return guard.response;
  const me = findStaff(await listStaff(), guard.session);
  if (!me) return fail('Недостаточно прав.', 403);
  const after = new URL(request.url).searchParams.get('after')?.slice(0, 100) || undefined;
  try {
    return NextResponse.json({ ok: true, me: me.key, messages: chatForViewer(await listChatMessages(after), me) }, { headers: NO_STORE });
  } catch {
    return fail('Чат временно недоступен.', 500);
  }
}

export async function POST(request: Request) {
  const guard = await requireSession(request, { roles: [...ROLES] });
  if (guard.response) return guard.response;
  const staff = await listStaff();
  const me = findStaff(staff, guard.session);
  if (!me) return fail('Недостаточно прав.', 403);
  const retryAfter = postLimiter(me.key);
  if (retryAfter > 0) {
    return NextResponse.json({ ok: false, message: 'Слишком много сообщений. Подождите минуту.' }, { status: 429, headers: { ...NO_STORE, 'Retry-After': String(retryAfter) } });
  }
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  try {
    const message = await addChatMessage(me, typeof parsed.body.text === 'string' ? parsed.body.text : '');
    const badge = chatRoleBadge(message.role);
    const payload = { title: `Новое сообщение · ${message.name}${badge ? ` · ${badge}` : ''}`, body: message.text.slice(0, 120), tag: 'team-chat' };
    const byUrl = new Map<string, string[]>();
    for (const { key, url } of chatRecipients(staff, me.key)) byUrl.set(url, [...(byUrl.get(url) ?? []), key]);
    await Promise.all([...byUrl].map(([url, keys]) =>
      notifyKeys(keys, { ...payload, url }, `chat:${message.id}:${url}`, { category: 'team-chat' }).catch(() => undefined)));
    return NextResponse.json({ ok: true, message }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ChatInputError) return fail(error.message, 400);
    return fail('Не удалось отправить сообщение.', 500);
  }
}
