import { NextResponse } from 'next/server';
import { getFinanceReport } from '@/lib/finance/data';
import { cellSumOf, operationsForCell } from '@/lib/finance/engine';
import { financeAccessError, financeErrorResponse, parsePeriod } from '@/lib/finance/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_OPERATIONS = 5000;

export async function GET(request: Request) {
  const denied = await financeAccessError(request);
  if (denied) return denied;
  const search = new URL(request.url).searchParams;
  const period = parsePeriod(search);
  if (period instanceof NextResponse) return period;
  const cell = search.get('cell') ?? '';
  const payment = search.get('payment') ?? 'all';
  if (!/^(row|unmapped|block|total)(:[\w.:-]{1,200})?$/.test(cell) || !['all', 'cash', 'cashless'].includes(payment)) {
    return NextResponse.json({ ok: false, message: 'Некорректная ячейка отчёта.' }, { status: 400 });
  }
  try {
    const { report } = await getFinanceReport(period.from, period.to);
    const operations = operationsForCell(report, cell, payment as 'all' | 'cash' | 'cashless')
      .sort((left, right) => left.date.localeCompare(right.date));
    return NextResponse.json({ ok: true, total: operations.length, sum: cellSumOf(report, cell, operations), operations: operations.slice(0, MAX_OPERATIONS) });
  } catch (error) {
    return financeErrorResponse(error);
  }
}
