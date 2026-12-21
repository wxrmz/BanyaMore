import { NextResponse } from 'next/server';
import {
  authenticateAdminCredentials,
  clearFailedAccountLogins,
  clearFailedLogins,
  getClientRateLimitKey,
  isAccountLoginRateLimited,
  isAdminAuthConfigured,
  isLoginRateLimited,
  isSameOriginRequest,
  recordFailedAccountLogin,
  recordFailedLogin,
  setAdminSessionCookie,
} from '@/lib/adminAuth';
import { getAdminAccess } from '@/lib/adminRoles';
import { readJsonBody, RequestBodyTooLargeError } from '@/lib/requestBody';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ ok: false, message: 'Forbidden.' }, { status: 403 });
  }

  if (!isAdminAuthConfigured()) {
    return NextResponse.json({ ok: false, message: 'Admin authentication is not configured.' }, { status: 503 });
  }

  const rateLimitKey = getClientRateLimitKey(request);

  if (isLoginRateLimited(rateLimitKey)) {
    return NextResponse.json({ ok: false, message: 'Too many login attempts.' }, { status: 429 });
  }

  recordFailedLogin(rateLimitKey);

  let body: unknown;

  try {
    body = await readJsonBody(request);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ ok: false, message: 'Request body is too large.' }, { status: 413 });
    }

    return NextResponse.json({ ok: false, message: 'Некорректный JSON.' }, { status: 400 });
  }

  const login = typeof body === 'object' && body !== null && 'login' in body ? body.login : null;
  const password = typeof body === 'object' && body !== null && 'password' in body ? body.password : null;
  const remember = typeof body === 'object' && body !== null && 'remember' in body && body.remember === true;

  if (typeof login === 'string' && isAccountLoginRateLimited(login)) {
    return NextResponse.json({ ok: false, message: 'Too many login attempts.' }, { status: 429 });
  }

  const identity =
    typeof login === 'string' && typeof password === 'string'
      ? await authenticateAdminCredentials(login, password)
      : null;

  if (!identity) {
    if (typeof login === 'string') recordFailedAccountLogin(login);
    return NextResponse.json({ ok: false, message: 'Неверный логин или пароль.' }, { status: 401 });
  }

  clearFailedLogins(rateLimitKey);
  clearFailedAccountLogins(login as string);
  await setAdminSessionCookie(identity, remember);

  return NextResponse.json({
    ok: true,
    role: identity.role,
    access: getAdminAccess(identity.role),
    ...(identity.role === 'worker'
      ? { redirect: '/worker', name: identity.name, permissions: identity.permissions }
      : {}),
  });
}
