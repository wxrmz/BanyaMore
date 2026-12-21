import { createWindowCounter } from './rateLimit.ts';
import { requireAdminConfig } from './adminAccounts.ts';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { isSameOriginRequest as matchesAdminOrigin } from './adminRequestOrigin.ts';
import type { AdminRole, WorkerPermissions } from './adminRoles.ts';
import { isSessionRevoked, revokeSession } from './adminSessionRevocation.ts';
import { getWorkerSync, passwordFingerprint, verifyWorkerCredentials } from './workers.ts';

const COOKIE_NAME = 'banyamore-admin-session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 12;
const REMEMBERED_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const loginAttempts = createWindowCounter({ limit: LOGIN_MAX_ATTEMPTS, windowMs: LOGIN_WINDOW_MS });
const LOGIN_MAX_ATTEMPTS_PER_ACCOUNT = 20;
const accountAttempts = createWindowCounter({ limit: LOGIN_MAX_ATTEMPTS_PER_ACCOUNT, windowMs: LOGIN_WINDOW_MS });
const accountKey = (login: string) => login.trim().toLowerCase().slice(0, 64);

export type AdminIdentity = {
  login: string;
  role: AdminRole;
  workerId?: string;
  name?: string;
  permissions?: WorkerPermissions;
};

const sign = (value: string) => {
  const { sessionSecret } = requireAdminConfig();

  return createHmac('sha256', sessionSecret).update(value).digest('hex');
};

const digest = (value: string) => createHash('sha256').update(value).digest();

const safeEqual = (left: string, right: string) => timingSafeEqual(digest(left), digest(right));

const accountFingerprint = (password: string) => sign(`pw:${password}`).slice(0, 16);

export const isAdminAuthConfigured = () => {
  try {
    requireAdminConfig();
    return true;
  } catch {
    return false;
  }
};

export const isSameOriginRequest = (request: Request) =>
  matchesAdminOrigin(request, process.env.ADMIN_PUBLIC_ORIGIN?.trim());

export const authenticateAdminCredentials = async (login: string, password: string): Promise<AdminIdentity | null> => {
  const config = requireAdminConfig();

  for (const account of config.accounts) {
    const loginMatches = safeEqual(login, account.login);
    const passwordMatches = safeEqual(password, account.password);

    if (loginMatches && passwordMatches) {
      return { login: account.login, role: account.role };
    }
  }

  const worker = await verifyWorkerCredentials(login, password);
  return worker
    ? { login: worker.login, role: 'worker', workerId: worker.id, name: worker.name, permissions: worker.permissions }
    : null;
};

export const isLoginRateLimited = (key: string) => loginAttempts.blocked(key);
export const recordFailedLogin = (key: string) => { loginAttempts.hit(key); };
export const clearFailedLogins = (key: string) => { loginAttempts.clear(key); };
export const isAccountLoginRateLimited = (login: string) => accountAttempts.blocked(accountKey(login));
export const recordFailedAccountLogin = (login: string) => { accountAttempts.hit(accountKey(login)); };
export const clearFailedAccountLogins = (login: string) => { accountAttempts.clear(accountKey(login)); };

export { getClientRateLimitKey } from './clientIp.ts';

export const createSessionValue = (identity: AdminIdentity, maxAgeSeconds: number) => {
  const worker = identity.role === 'worker' && identity.workerId ? getWorkerSync(identity.workerId) : null;
  if (identity.role === 'worker' && !worker) throw new Error('Unknown worker.');
  const account = identity.role === 'worker'
    ? null
    : requireAdminConfig().accounts.find((candidate) => candidate.login === identity.login && candidate.role === identity.role);
  if (identity.role !== 'worker' && !account) throw new Error('Unknown account.');
  const payload = Buffer.from(
    JSON.stringify({
      login: identity.login,
      role: identity.role,
      sid: randomUUID(),
      expiresAt: Date.now() + maxAgeSeconds * 1000,
      ...(worker ? { workerId: worker.id, pw: passwordFingerprint(worker.passwordHash) } : {}),
      ...(account ? { pw: accountFingerprint(account.password) } : {}),
    }),
  ).toString('base64url');

  return `${payload}.${sign(payload)}`;
};

type SessionPayload = {
  login?: string;
  role?: AdminRole;
  sid?: string;
  expiresAt?: number;
  workerId?: string;
  pw?: string;
};

const readSignedSession = (sessionValue: string | undefined): SessionPayload | null => {
  if (!sessionValue) return null;

  try {
    const [payload, signature] = sessionValue.split('.');

    if (!payload || !signature || !safeEqual(signature, sign(payload))) {
      return null;
    }

    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SessionPayload;
  } catch {
    return null;
  }
};

export const getAdminSessionFromValue = (sessionValue: string | undefined): AdminIdentity | null => {
  try {
    const session = readSignedSession(sessionValue);
    if (!session) return null;

    if (typeof session.expiresAt !== 'number' || session.expiresAt <= Date.now()) {
      return null;
    }

    if (typeof session.sid !== 'string' || !session.sid || isSessionRevoked(session.sid)) {
      return null;
    }

    const { accounts } = requireAdminConfig();

    if (session.role === 'worker') {
      const worker = typeof session.workerId === 'string' ? getWorkerSync(session.workerId) : null;
      if (!worker || worker.disabled || session.pw !== passwordFingerprint(worker.passwordHash)) return null;
      return {
        login: worker.login,
        role: 'worker',
        workerId: worker.id,
        name: worker.name,
        permissions: { ...worker.permissions },
      };
    }

    const account = accounts.find(
      (candidate) => candidate.login === session.login && candidate.role === session.role,
    );

    return account && session.pw === accountFingerprint(account.password)
      ? { login: account.login, role: account.role }
      : null;
  } catch {
    return null;
  }
};

export async function getAdminSession() {
  const cookieStore = await cookies();

  return getAdminSessionFromValue(cookieStore.get(COOKIE_NAME)?.value);
}

const OWNER_LEVEL: AdminRole[] = ['owner', 'director'];
const DEFAULT_ROLES: AdminRole[] = ['admin', 'owner', 'director'];

export async function requireSession(
  request: Request,
  options: { roles?: AdminRole[]; permission?: keyof WorkerPermissions; mutating?: boolean } = {},
): Promise<{ session: AdminIdentity; response?: undefined } | { response: NextResponse; session?: undefined }> {
  const mutating = options.mutating ?? !['GET', 'HEAD'].includes(request.method.toUpperCase());
  if (mutating && !isSameOriginRequest(request)) {
    return { response: NextResponse.json({ ok: false, message: 'Forbidden.' }, { status: 403 }) };
  }

  const session = await getAdminSession();
  if (!session) {
    return { response: NextResponse.json({ ok: false, message: 'Требуется вход.' }, { status: 401 }) };
  }

  const roles = new Set(options.roles ?? DEFAULT_ROLES);
  if (OWNER_LEVEL.some((role) => roles.has(role))) OWNER_LEVEL.forEach((role) => roles.add(role));
  if (options.permission) roles.add('worker');

  const allowed = roles.has(session.role)
    && (session.role !== 'worker' || !options.permission || session.permissions?.[options.permission] === true);

  return allowed
    ? { session }
    : { response: NextResponse.json({ ok: false, message: 'Недостаточно прав.' }, { status: 403 }) };
}

export async function setAdminSessionCookie(identity: AdminIdentity, remember = false) {
  const cookieStore = await cookies();
  const maxAge = remember ? REMEMBERED_SESSION_MAX_AGE_SECONDS : SESSION_MAX_AGE_SECONDS;

  cookieStore.set({
    name: COOKIE_NAME,
    value: createSessionValue(identity, maxAge),
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    ...(remember ? { maxAge } : {}),
    priority: 'high',
  });
}

export async function clearAdminSessionCookie() {
  const cookieStore = await cookies();
  const session = readSignedSession(cookieStore.get(COOKIE_NAME)?.value);

  if (session && typeof session.sid === 'string' && typeof session.expiresAt === 'number') {
    await revokeSession(session.sid, session.expiresAt);
  }

  cookieStore.set({
    name: COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}
