import { NextResponse } from 'next/server';
import { getFinanceReport } from '@/lib/finance/data';
import { financeReportToXlsx } from '@/lib/finance/excel';
import { financeAccessError, financeErrorResponse, parsePeriod, previousPeriod } from '@/lib/finance/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = await financeAccessError(request);
  if (denied) return denied;
  const search = new URL(request.url).searchParams;
  const period = parsePeriod(search);
  if (period instanceof NextResponse) return period;
  const view = search.get('view') === 'expenses' ? 'expenses' : search.get('view') === 'income' ? 'income' : undefined;
  try {
    const { report } = await getFinanceReport(period.from, period.to);
    const prev = !view && search.get('compare') === '1' ? previousPeriod(period.from, period.to) : null;
    const previous = prev ? (await getFinanceReport(prev.from, prev.to)).report : null;
    return new NextResponse(new Uint8Array(financeReportToXlsx(report, previous, view)), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${view ?? 'finance'}-${period.from}_${period.to}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return financeErrorResponse(error);
  }
}
