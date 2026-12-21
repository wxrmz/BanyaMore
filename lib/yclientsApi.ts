import { API_BASE } from './yclientsConfig.ts';
import {
  cachedYclientsValue,
  fetchYclientsWithRetry,
  yclientsCacheTtlMs,
} from './yclientsTransport.ts';

type YclientsEnvelope<T> = {
  success?: boolean;
  data?: T;
  meta?: { message?: string } | unknown[];
};

export class YclientsReportsError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 502, code = 'yclients_error') {
    super(message);
    this.name = 'YclientsReportsError';
    this.status = status;
    this.code = code;
  }
}

const partnerToken = () => process.env.YCLIENTS_PARTNER_TOKEN ?? process.env.YCLIENTS_API_KEY;
const userToken = () => process.env.YCLIENTS_USER_TOKEN;
const messageFromMeta = (meta: YclientsEnvelope<unknown>['meta']) =>
  meta && !Array.isArray(meta) && typeof meta.message === 'string' ? meta.message : '';

export async function yclientsRequest<T>(path: string, init?: RequestInit, options: { force?: boolean } = {}): Promise<T> {
  const partner = partnerToken();
  const user = userToken();
  if (!partner || !user) {
    throw new YclientsReportsError(
      'Для отчётов нужны YCLIENTS_PARTNER_TOKEN и YCLIENTS_USER_TOKEN.',
      503,
      'yclients_not_configured',
    );
  }

  const method = init?.method?.toUpperCase() ?? 'GET';
  const load = async () => {
    let response: Response;
    try {
      response = await fetchYclientsWithRetry(`${API_BASE}${path}`, {
        ...init,
        cache: 'no-store',
        headers: {
          Accept: 'application/vnd.yclients.v2+json',
          Authorization: `Bearer ${partner}, User ${user}`,
          ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
          ...init?.headers,
        },
      }, method === 'GET' ? 5 : 1);
    } catch {
      throw new YclientsReportsError('YCLIENTS временно не отвечает.');
    }
    if (response.status === 204 && method !== 'GET') return undefined as T;
    const payload = (await response.json().catch(() => null)) as YclientsEnvelope<T> | T | null;
    if (response.ok && Array.isArray(payload)) return payload as T;
    const envelope = payload as YclientsEnvelope<T> | null;
    if (response.ok && method !== 'GET' && envelope?.success === true && envelope.data === undefined) return undefined as T;
    if (!response.ok || envelope?.success === false || envelope?.data === undefined) {
      const permissionDenied = response.status === 401 || response.status === 403;
      throw new YclientsReportsError(
        permissionDenied
          ? `YCLIENTS отклонил запрос: ${messageFromMeta(envelope?.meta) || 'у токена недостаточно прав.'}`
          : messageFromMeta(envelope?.meta) || 'YCLIENTS временно не отвечает.',
        response.status || 502,
        permissionDenied ? 'yclients_permissions' : 'yclients_error',
      );
    }
    return envelope.data;
  };

  return method === 'GET' && !options.force
    ? cachedYclientsValue(`user:${path}`, yclientsCacheTtlMs(path), load)
    : load();
}

export async function fetchPages<T>(makePath: (page: number, count: number) => string, count: number, options: { force?: boolean } = {}) {
  const result: T[] = [];
  for (let page = 1; page <= 100; page += 1) {
    const batch = await yclientsRequest<T[]>(makePath(page, count), undefined, options);
    result.push(...batch);
    if (batch.length < count) return result;
  }
  throw new YclientsReportsError('YCLIENTS вернул слишком много страниц. Уменьшите период запроса.');
}
