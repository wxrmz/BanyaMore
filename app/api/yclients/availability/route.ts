import { NextResponse } from 'next/server';
import { BOOKING_URL, isAvailabilityConfigured, loadAvailability } from '@/lib/yclientsAvailability';
import { YCLIENTS_COMPANY_ID as COMPANY_ID } from '@/lib/yclientsConfig';
import { isValidIsoDate, reportRangeDays } from '@/lib/adminDateRange';
import { vladivostokDate } from '@/lib/vladivostokTime';
import { getAdminSession } from '@/lib/adminAuth';
import { getClientRateLimitKey } from '@/lib/clientIp';
import { createRateLimiter } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PUBLIC_MIN_OFFSET_DAYS = -1;
const PUBLIC_MAX_OFFSET_DAYS = 366;
const publicRateLimit = createRateLimiter({ limit: 30, windowMs: 60_000 });

export async function GET(request: Request) {
  if (!isAvailabilityConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        bookingUrl: BOOKING_URL,
        message: 'Availability calendar is not configured yet.',
      },
      { status: 503 },
    );
  }

  const adminSession = await getAdminSession();
  const isAdmin = adminSession !== null && adminSession.role !== 'worker' && adminSession.role !== 'copy';

  if (!isAdmin) {
    const retryAfter = publicRateLimit(getClientRateLimitKey(request));
    if (retryAfter > 0) {
      return NextResponse.json(
        { ok: false, bookingUrl: BOOKING_URL, message: 'Слишком много запросов. Попробуйте через минуту.' },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } },
      );
    }
  }

  const { searchParams } = new URL(request.url);
  const from = searchParams.get('from') ?? vladivostokDate(new Date());
  const requestedDays = searchParams.get('days');
  const parsedDays = requestedDays === null ? 7 : Number(requestedDays);

  if (!isValidIsoDate(from) || !Number.isFinite(parsedDays)) {
    return NextResponse.json(
      { ok: false, bookingUrl: BOOKING_URL, message: 'Некорректные параметры календаря.' },
      { status: 400 },
    );
  }

  if (!isAdmin) {
    const offset = reportRangeDays(vladivostokDate(new Date()), from) - 1;
    if (offset < PUBLIC_MIN_OFFSET_DAYS || offset > PUBLIC_MAX_OFFSET_DAYS) {
      return NextResponse.json(
        { ok: false, bookingUrl: BOOKING_URL, message: 'Дата вне доступного периода.' },
        { status: 400 },
      );
    }
  }

  const days = Math.min(Math.max(Math.trunc(parsedDays), 1), 32);

  try {
    const result = await loadAvailability(from, days);

    if (!result) {
      return NextResponse.json(
        {
          ok: false,
          bookingUrl: BOOKING_URL,
          message: 'Availability calendar is temporarily unavailable.',
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      companyId: COMPANY_ID,
      bookingUrl: BOOKING_URL,
      generatedAt: new Date().toISOString(),
      baths: result.baths,
      days: result.days,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        bookingUrl: BOOKING_URL,
        message: 'Availability calendar is temporarily unavailable.',
      },
      { status: 502 },
    );
  }
}
