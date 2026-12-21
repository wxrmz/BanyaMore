import { NextResponse } from 'next/server';
import { isSameOriginRequest } from './adminAuth.ts';
import { getClientRateLimitKey } from './clientIp.ts';
import { createRateLimiter } from './rateLimit.ts';
import { readJsonBody, RequestBodyTooLargeError } from './requestBody.ts';

const readLimiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
const writeLimiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

const NO_STORE = { 'Cache-Control': 'no-store' };

export const appJson = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });

export function guardPublic(request: Request, { mutating = false } = {}): NextResponse | null {
  if (mutating && !isSameOriginRequest(request)) return appJson({ ok: false, message: 'Forbidden.' }, 403);
  const retryAfter = (mutating ? writeLimiter : readLimiter)(getClientRateLimitKey(request));
  if (retryAfter > 0) {
    return appJson({ ok: false, message: 'Слишком много запросов. Попробуйте через минуту.' }, 429, { 'Retry-After': String(retryAfter) });
  }
  return null;
}

export async function readBody(request: Request): Promise<{ body: Record<string, unknown> } | { response: NextResponse }> {
  try {
    const body = await readJsonBody(request);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { response: appJson({ ok: false, message: 'Некорректные данные.' }, 400) };
    return { body: body as Record<string, unknown> };
  } catch (error) {
    const tooLarge = error instanceof RequestBodyTooLargeError;
    return { response: appJson({ ok: false, message: tooLarge ? 'Запрос слишком большой.' : 'Некорректный JSON.' }, tooLarge ? 413 : 400) };
  }
}
