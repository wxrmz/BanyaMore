import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { notifyWorkers } from '@/lib/workerPush';
import { readBody } from '@/lib/clientApi';
import { applyCleaningAction, CLEANING_ACTIONS, isCleaningTaskId, PROBLEM_MAX_LENGTH, type CleaningAction } from '@/lib/cleaning';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ taskId: string }> };

const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status });

export async function POST(request: Request, { params }: Context) {
  const guard = await requireSession(request, { roles: ['owner', 'admin'], permission: 'cleaning' });
  if (guard.response) return guard.response;
  const { taskId } = await params;
  if (!isCleaningTaskId(taskId)) return fail('Задача не найдена.', 404);

  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  const { action, text } = parsed.body;
  if (!CLEANING_ACTIONS.includes(action as CleaningAction)) return fail('Неизвестное действие.');
  const problem = typeof text === 'string' ? text.trim() : '';
  if (action === 'problem' && !problem) return fail('Опишите проблему.');
  if (problem.length > PROBLEM_MAX_LENGTH) return fail(`Не больше ${PROBLEM_MAX_LENGTH} символов.`);

  const who = guard.session.name || guard.session.login;
  const task = await applyCleaningAction(taskId, action as CleaningAction, problem, who);
  if (task?.event?.action === 'problem') {
    await notifyWorkers('admins', { title: `Проблема с уборкой · ${task.bathTitle}`, body: 'Откройте карточку задачи.',
      url: `/worker?tab=cleaning&task=${encodeURIComponent(taskId)}`, tag: `cleaning-issue-${taskId}` },
    `cleaning-problem:${taskId}:${task.event.at}`).catch(() => undefined);
  }
  return task ? NextResponse.json({ ok: true, task }) : fail('Задача не найдена.', 404);
}
