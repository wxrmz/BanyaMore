import { NextResponse } from 'next/server';
import { readBody } from '@/lib/clientApi';
import { getFinanceReport } from '@/lib/finance/data';
import { resolveMapping } from '@/lib/finance/engine';
import { financeAccessError, financeErrorResponse, parsePeriod } from '@/lib/finance/http';
import type { MappingAction } from '@/lib/finance/mappingActions';
import { readFinanceMapping, updateFinanceMapping } from '@/lib/finance/store';
import { FINANCE_BLOCKS } from '@/lib/finance/structure';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const denied = await financeAccessError(request);
  if (denied) return denied;
  const period = parsePeriod(new URL(request.url).searchParams);
  if (period instanceof NextResponse) return period;
  try {
    const [{ report }, store] = await Promise.all([getFinanceReport(period.from, period.to), readFinanceMapping()]);
    return NextResponse.json({
      ok: true,
      blocks: FINANCE_BLOCKS,
      rows: resolveMapping(store).rows,
      articles: report.articles,
      items: report.items,
      accounts: report.accounts,
      unmapped: report.unmapped,
      unmappedOperations: report.operations.filter((op) => op.row === null).slice(0, 500),
      updatedAt: store.updatedAt ?? null,
    });
  } catch (error) {
    return financeErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const denied = await financeAccessError(request, true);
  if (denied) return denied;
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  try {
    const error = await updateFinanceMapping(parsed.body as MappingAction);
    if (error) return NextResponse.json({ ok: false, message: error }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, message: 'Не удалось сохранить сопоставление.' }, { status: 500 });
  }
}
