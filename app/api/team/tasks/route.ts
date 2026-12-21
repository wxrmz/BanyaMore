import { NextResponse } from 'next/server';
import { adminAccountsPublic } from '@/lib/adminAccounts';
import { requireSession } from '@/lib/adminAuth';
import { readBody } from '@/lib/clientApi';
import { findStaff } from '@/lib/teamChat';
import { addReminder, assignTask, completeTask, createTask, listTasks, markProblem, removeReminder, TaskError, taskForViewer, taskToNudge, visibleTasks } from '@/lib/teamTasks';
import { localDateTimeToMs } from '@/lib/clientContent';
import { listStaff, notifyKeys } from '@/lib/workerPush';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const fail = (message: string, status: number) => NextResponse.json({ ok: false, message }, { status, headers: NO_STORE });
const str = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: ['admin', 'owner', 'director', 'worker'] });
  if (guard.response) return guard.response;
  const staff = await listStaff();
  const me = findStaff(staff, guard.session);
  if (!me) return fail('Недостаточно прав.', 403);
  try {
    const { active, history, personal } = visibleTasks(me, await listTasks());
    const people = me.role === 'worker' ? {} : {
      admins: adminAccountsPublic().filter((account) => account.role === 'admin').map(({ login, name }) => ({ login, name })),
      workers: staff.filter((member) => member.role === 'worker').map(({ key, name }) => ({ id: key, name })),
    };
    const view = (list: typeof active) => list.map((task) => taskForViewer(task, me));
    return NextResponse.json({ ok: true, me: me.key, role: me.role, active: view(active), history: view(history), ...(personal ? { personal } : {}), ...people }, { headers: NO_STORE });
  } catch {
    return fail('Задачи временно недоступны.', 500);
  }
}

export async function POST(request: Request) {
  const guard = await requireSession(request, { roles: ['admin', 'owner', 'director'] });
  if (guard.response) return guard.response;
  const me = findStaff(await listStaff(), guard.session);
  if (!me) return fail('Недостаточно прав.', 403);
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  const { body } = parsed;
  const id = str(body.id, 100);
  try {
    switch (body.action) {
      case 'create': {
        const task = await createTask(me, {
          toAdmin: str(body.toAdmin, 200), title: str(body.title, 1000), description: str(body.description, 4000),
          personal: body.personal === true, workerId: str(body.workerId, 200),
        });
        if (me.role === 'admin') {
          if (task.assignee) {
            await notifyKeys([task.assignee], { title: 'Вам назначена задача', body: task.title, url: `/worker?tab=tasks&task=${task.id}`, tag: `task-${task.id}` },
              `task:${task.id}:assign:${task.assignee}:${task.assignedAt}`, { category: 'team-tasks' }).catch(() => undefined);
          }
          return NextResponse.json({ ok: true, task }, { headers: NO_STORE });
        }
        const from = me.role === 'director' ? 'директора' : 'владельца';
        await notifyKeys([`admin:${task.toAdmin}`], { title: `Новая задача от ${from}`, body: task.title, url: `/admin/tasks?task=${task.id}`, tag: `task-${task.id}` },
          `task:${task.id}:create`, { category: 'team-tasks' }).catch(() => undefined);
        return NextResponse.json({ ok: true, task }, { headers: NO_STORE });
      }
      case 'assign': {
        const task = await assignTask(me, id, str(body.workerId, 200));
        if (task.assignee) {
          await notifyKeys([task.assignee], { title: 'Вам назначена задача', body: task.title, url: `/worker?tab=tasks&task=${task.id}`, tag: `task-${task.id}` },
            `task:${task.id}:assign:${task.assignee}:${task.assignedAt}`, { category: 'team-tasks' }).catch(() => undefined);
        }
        return NextResponse.json({ ok: true, task }, { headers: NO_STORE });
      }
      case 'problem':
      case 'complete': {
        const problem = body.action === 'problem';
        const task = problem ? await markProblem(me, id, str(body.reason, 2000)) : await completeTask(me, id);
        return NextResponse.json({ ok: true, task }, { headers: NO_STORE });
      }
      case 'addReminder': {
        const at = str(body.at, 16);
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)) return fail('Выберите дату и время.', 400);
        const task = await addReminder(me, id, localDateTimeToMs(at));
        return NextResponse.json({ ok: true, task }, { headers: NO_STORE });
      }
      case 'removeReminder': {
        const task = await removeReminder(me, id, str(body.reminderId, 100));
        return NextResponse.json({ ok: true, task }, { headers: NO_STORE });
      }
      case 'nudge': {
        const task = await taskToNudge(me, id);
        const result = await notifyKeys([task.assignee as string], {
          title: 'Напоминание: задача не выполнена', body: task.title, url: `/worker?tab=tasks&task=${task.id}`, tag: `task-${task.id}`,
        }, `task:${task.id}:nudge:${Math.floor(Date.now() / 60_000)}`, { category: 'team-tasks' }).catch(() => null);
        if (!result) return fail('Не удалось отправить напоминание.', 502);
        if (result.skipped) return fail('Напоминание уже отправлено, попробуйте через минуту.', 409);
        if (!result.sent) return fail('У работника не включены уведомления на устройстве.', 409);
        return NextResponse.json({ ok: true, task }, { headers: NO_STORE });
      }
      default:
        return fail('Неизвестное действие.', 400);
    }
  } catch (error) {
    if (error instanceof TaskError) return fail(error.message, error.status);
    return fail('Не удалось сохранить задачу.', 500);
  }
}
