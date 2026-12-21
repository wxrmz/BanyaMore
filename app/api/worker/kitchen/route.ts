import { NextResponse } from 'next/server';
import { scheduleRecords } from '@/lib/yclientsJournal';
import { requireSession } from '@/lib/adminAuth';
import { refreshWorkerDataIfStale, workerPollStatus } from '@/lib/jobs/workerJobs';
import { applyKitchenAction, listKitchenFeed, listKitchenHistory } from '@/lib/kitchen';
import { readBody } from '@/lib/clientApi';
import { listStaff, notifyKeys } from '@/lib/workerPush';
import { clock, workWindow } from '@/lib/workerRecords';
import { adminKeys, DISPATCH_LABELS, kitchenProblemNotice, listDispatches, liveDispatches, readDispatches, setDispatchStatus, type KitchenDispatch } from '@/lib/kitchenDispatch';
import { isValidIsoDate } from '@/lib/adminDateRange';

const orderDto = (order: KitchenDispatch) => ({
  id: order.recordId, bathTitle: order.bathTitle, date: order.date, readyAt: new Date(order.readyAt).toISOString(), readyClock: clock(order.readyAt),
  sentClock: clock(order.sentAt), status: order.status, statusLabel: DISPATCH_LABELS[order.status], comment: order.comment ?? null,
  items: order.items.map((item) => ({ name: item.name, qty: item.qty, weight: item.weight ?? null })),
});

const withDispatch = <T extends { id: string }>(orders: T[], sent: Awaited<ReturnType<typeof readDispatches>>) =>
  orders.flatMap((order) => { const dispatch = sent[order.id.split('-v')[0]]; return dispatch ? [{ ...order, dispatch: orderDto(dispatch) }] : []; });

const sentFeed = async (date: string) => withDispatch(await listKitchenFeed(date), await readDispatches());

async function historyOf(date: string) {
  const sent = await readDispatches();
  const archived = withDispatch((await listKitchenHistory()).filter((order) => workWindow(Date.parse(order.at)).workDate === date), sent);
  const past = date < workWindow(Date.now()).workDate;
  const seen = new Set<string>();
  return [...withDispatch(await listKitchenFeed(date), sent), ...archived].filter((order) => {
    const key = order.id.split('-v')[0];
    if (seen.has(key)) return false;
    seen.add(key);
    return order.kind === 'cancelled' || order.dispatch.status === 'done'
      || Boolean(order.workflow?.some((event) => event.action === 'done' || (past && event.action === 'problem')));
  });
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: ['owner', 'admin'], permission: 'kitchen' });
  if (guard.response) return guard.response;

  const search = new URL(request.url).searchParams;
  if (search.get('view') === 'history') {
    const date = search.get('date');
    if (date === null) return NextResponse.json({ ok: true, orders: await listKitchenHistory() });
    if (guard.session.role === 'worker') return NextResponse.json({ ok: false, message: 'Недостаточно прав.' }, { status: 403 });
    if (!isValidIsoDate(date)) return NextResponse.json({ ok: false, message: 'Выберите дату.' }, { status: 400 });
    return NextResponse.json({ ok: true, date, orders: await historyOf(date) });
  }
  if (search.get('view') === 'upcoming') {
    const date = search.get('date') ?? '';
    if (!isValidIsoDate(date)) return NextResponse.json({ ok: false, message: 'Выберите дату.' }, { status: 400 });
    const stored = await listDispatches(date);
    const records = stored.length ? await scheduleRecords(date).catch(() => null) : [];
    const orders = records ? liveDispatches(stored, records) : stored;
    return NextResponse.json({ ok: true, date, orders: orders.map(orderDto), failing: !records });
  }
  const day = search.get('day') === 'yesterday' ? 'yesterday' : 'today';
  const { workDate: date } = workWindow(Date.now() - (day === 'yesterday' ? 24 * 60 * 60 * 1000 : 0));
  refreshWorkerDataIfStale();
  const orders = await sentFeed(date);
  return NextResponse.json({ ok: true, day, date, orders, failing: workerPollStatus().failing });
}


export async function POST(request: Request) {
  const guard = await requireSession(request, { roles: ['owner', 'admin'], permission: 'kitchen' });
  if (guard.response) return guard.response;
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  const { id, action, text, order } = parsed.body;
  if (order !== undefined) {
    if (!Number.isSafeInteger(order) || (order as number) < 1 || (action !== 'accept' && action !== 'complete')) {
      return NextResponse.json({ ok: false, message: 'Проверьте заказ.' }, { status: 400 });
    }
    const changed = await setDispatchStatus(order as number, action, guard.session.name || guard.session.login);
    if (!changed) return NextResponse.json({ ok: false, message: 'Заказ не найден. Обновите экран.' }, { status: 404 });
    return NextResponse.json({ ok: true, order: orderDto(changed) });
  }
  const details = typeof text === 'string' ? text.trim() : '';
  if (typeof id !== 'string' || !/^\d{1,15}-v\d{1,9}$/.test(id) || (action !== 'start' && action !== 'done' && action !== 'problem')
    || (action === 'problem' && (!details || details.length > 300))) {
    return NextResponse.json({ ok: false, message: 'Проверьте действие и описание проблемы.' }, { status: 400 });
  }
  const result = await applyKitchenAction(id, action, details, guard.session.name || guard.session.login);
  if (!result) return NextResponse.json({ ok: false, message: 'Заказ изменился. Обновите экран.' }, { status: 409 });
  if (result.event?.action === 'problem') {
    const notice = kitchenProblemNotice({ recordId: Number(id.split('-v')[0]), bathTitle: result.order.bathTitle,
      date: workWindow(Date.parse(result.order.at)).workDate });
    await listStaff().then((staff) => notifyKeys(adminKeys(staff), notice, `kitchen-problem:${id}:${result.event?.at}`)).catch(() => undefined);
  }
  return NextResponse.json({ ok: true, order: result.order });
}
