import { NextResponse } from 'next/server';
import { getFinanceReport } from '@/lib/finance/data';
import type { FinanceReport } from '@/lib/finance/engine';
import { financeAccessError, financeErrorResponse, parsePeriod, previousPeriod } from '@/lib/finance/http';
import { readFinanceSync } from '@/lib/finance/store';
import { variableExpenseGroups } from '@/lib/finance/detail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const summary = ({ from, to, blocks, unmapped, totals, excluded, possibleDuplicates, bathRevenue, warnings }: FinanceReport) => ({ from, to, blocks, unmapped, totals, excluded, possibleDuplicates, bathRevenue, warnings });

async function respond(request: Request, force: boolean) {
  const denied = await financeAccessError(request, force);
  if (denied) return denied;
  const search = new URL(request.url).searchParams;
  const period = parsePeriod(search);
  if (period instanceof NextResponse) return period;
  try {
    const current = await getFinanceReport(period.from, period.to, force);
    const prev = search.get('compare') === '1' ? previousPeriod(period.from, period.to) : null;
    const previous = prev ? await getFinanceReport(prev.from, prev.to, force) : null;
    const sync = await readFinanceSync();
    return NextResponse.json({
      ok: true,
      report: summary(current.report),
      ...(search.get('view') === 'expenses' ? { expenses: variableExpenseGroups(current.report) } : {}),
      previous: previous ? summary(previous.report) : null,
      fetchedAt: current.fetchedAt,
      lastSuccessAt: sync.lastSuccessAt,
    });
  } catch (error) {
    return financeErrorResponse(error);
  }
}

export const GET = (request: Request) => respond(request, false);
export const POST = (request: Request) => respond(request, true);
