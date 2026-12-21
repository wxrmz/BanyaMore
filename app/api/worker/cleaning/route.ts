import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { cleaningForRole, listCleaningHistory, listCleaningTasks } from '@/lib/cleaning';
import { refreshWorkerDataIfStale, workerPollStatus } from '@/lib/jobs/workerJobs';
import { workerBaths, workWindow } from '@/lib/workerRecords';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: ['owner', 'admin'], permission: 'cleaning' });
  if (guard.response) return guard.response;

  const search = new URL(request.url).searchParams;
  if (search.get('view') === 'history') {
    const baths = workerBaths().map(({ id, title }) => ({ id, title }));
    const bath = search.get('bath') ?? '';
    const history = await listCleaningHistory(baths.some((item) => item.id === bath) ? bath : undefined);
    return NextResponse.json({ ok: true, baths, history: cleaningForRole(history.slice(0, 250), guard.session.role) });
  }
  refreshWorkerDataIfStale();
  const { tasks, syncedAt } = await listCleaningTasks(workWindow(Date.now()));
  return NextResponse.json({ ok: true, tasks: cleaningForRole(tasks, guard.session.role), syncedAt, failing: workerPollStatus().failing });
}
