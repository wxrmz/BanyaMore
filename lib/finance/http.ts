import { NextResponse } from 'next/server';
import { getAdminSession, isSameOriginRequest } from '../adminAuth.ts';
import { isValidIsoDate, reportRangeDays, shiftIsoDate } from '../adminDateRange.ts';
import { YclientsReportsError } from '../yclientsApi.ts';

const FINANCE_ROLES = new Set(['owner', 'director']);
export const MAX_FINANCE_RANGE_DAYS = 366;

export async function financeAccessError(request: Request, mutating = false): Promise<NextResponse | null> {
  if (mutating && !isSameOriginRequest(request)) {
    return NextResponse.json({ ok: false, message: 'Запрос отклонён.' }, { status: 403 });
  }
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ ok: false, message: 'Требуется вход в админ-панель.' }, { status: 401 });
  if (!FINANCE_ROLES.has(session.role)) return NextResponse.json({ ok: false, message: 'Раздел доступен только владельцу и директору.' }, { status: 403 });
  return null;
}

export function parsePeriod(search: URLSearchParams): { from: string; to: string } | NextResponse {
  const from = search.get('from') ?? '';
  const to = search.get('to') ?? '';
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) return NextResponse.json({ ok: false, message: 'Некорректная дата.' }, { status: 400 });
  const days = reportRangeDays(from, to);
  if (days < 1) return NextResponse.json({ ok: false, message: 'Начало периода позже конца.' }, { status: 400 });
  if (days > MAX_FINANCE_RANGE_DAYS) return NextResponse.json({ ok: false, message: `Период не длиннее ${MAX_FINANCE_RANGE_DAYS} дней.` }, { status: 400 });
  return { from, to };
}

export function previousPeriod(from: string, to: string) {
  const wholeMonth = from.endsWith('-01') && from.slice(0, 7) === to.slice(0, 7) && shiftIsoDate(to, 1).endsWith('-01');
  if (wholeMonth) {
    const prevTo = shiftIsoDate(from, -1);
    return { from: `${prevTo.slice(0, 7)}-01`, to: prevTo };
  }
  const days = reportRangeDays(from, to);
  return { from: shiftIsoDate(from, -days), to: shiftIsoDate(from, -1) };
}

export function financeErrorResponse(error: unknown) {
  if (error instanceof YclientsReportsError) {
    return NextResponse.json({ ok: false, message: error.code === 'yclients_permissions' ? 'YCLIENTS отклонил запрос: недостаточно прав.' : 'YCLIENTS временно не отвечает.' }, { status: error.status === 503 ? 503 : 502 });
  }
  return NextResponse.json({ ok: false, message: 'Не удалось сформировать финансовый отчёт.' }, { status: 500 });
}
