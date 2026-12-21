import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { scheduleRecords, workerBusyByBath } from '@/lib/yclientsJournal';
import { shiftIsoDate } from '@/lib/adminDateRange';
import { clock, workWindow } from '@/lib/workerRecords';
import { markSeen, readKnownBookings } from '@/lib/newBookings';
import { refreshWorkerDataIfStale } from '@/lib/jobs/workerJobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: [], permission: 'schedule' });
  if (guard.response) return guard.response;
  refreshWorkerDataIfStale();
  const { workDate: today } = workWindow(Date.now());
  const search = new URL(request.url).searchParams;
  const date = search.get('day') === 'tomorrow' ? shiftIsoDate(today, 1) : today;
  const fresh = search.get('fresh') === '1';
  try {
    const [records, known] = await Promise.all([scheduleRecords(date, fresh), readKnownBookings()]);
    const baths = workerBusyByBath(records, date);
    const candidates = baths.flatMap((bath) => bath.intervals.map((item) => item.recordId)).filter((id) => (known.ids?.[id] ?? 0) > 0);
    const viewer = guard.session.workerId ?? `admin:${guard.session.login}`;
    const unseen = new Set(await markSeen(viewer, candidates));
    return NextResponse.json({
      ok: true,
      date,
      baths: baths.map((bath) => ({
        bathId: bath.bathId,
        bathTitle: bath.bathTitle,
        intervals: bath.intervals.map((item) => ({ recordId: item.recordId, label: `${clock(item.start)}–${clock(item.end)}`, isNew: unseen.has(item.recordId) })),
      })),
    });
  } catch {
    return NextResponse.json({ ok: false, message: 'Расписание временно недоступно.' }, { status: 502 });
  }
}
