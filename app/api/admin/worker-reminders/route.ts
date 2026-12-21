import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { readBody } from '@/lib/clientApi';
import { notifyWorkers } from '@/lib/workerPush';
import { listWorkers } from '@/lib/workers';
import { isCleaningTaskId, readCleaningStore } from '@/lib/cleaning';
import { listKitchenFeed, listKitchenHistory } from '@/lib/kitchen';
import { workWindow } from '@/lib/workerRecords';

export async function POST(request: Request) {
  const guard = await requireSession(request);
  if (guard.response) return guard.response;
  const input = await readBody(request);
  if ('response' in input) return input.response;
  const { kind, task, recipients, text, requestId } = input.body;
  const message = typeof text === 'string' ? text.trim() : '';
  const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status });
  if (!Array.isArray(recipients) || !recipients.length || recipients.length > 100
    || recipients.some((id) => typeof id !== 'string' || id.length > 40)
    || !message || message.length > 300 || typeof requestId !== 'string' || !/^[\da-f-]{36}$/i.test(requestId)) {
    return fail('Укажите получателей и текст до 300 символов.');
  }
  if (kind !== 'all' && kind !== 'cleaning' && kind !== 'kitchen') return fail('Некорректный тип задачи.');
  if (kind === 'cleaning') {
    if (!isCleaningTaskId(task) || !(await readCleaningStore()).tasks[task]) return fail('Уборка не найдена.', 404);
  } else if (kind === 'kitchen') {
    const now = Date.now();
    const orders = (await Promise.all([listKitchenFeed(workWindow(now).workDate), listKitchenFeed(workWindow(now - 86_400_000).workDate), listKitchenHistory()])).flat();
    if (typeof task !== 'string' || !orders.some((order) => order.id === task)) return fail('Заказ не найден.', 404);
  }
  const workers = await listWorkers();
  const idList = [...new Set(recipients as string[])];
  if (!idList.every((id) => workers.some((worker) => worker.id === id && !worker.disabled && (kind === 'all' || worker.permissions[kind])))) {
    return fail('Один из получателей отключён или у него нет доступа к задаче.', 409);
  }
  const url = kind === 'all' ? '/worker' : `/worker?tab=${kind}&task=${encodeURIComponent(String(task))}`;
  const stats = await notifyWorkers(kind, { title: 'Напоминание · Баня Море', body: message, url },
    `manual:${guard.session.login}:${requestId}`, { source: 'manual', workerIds: idList });
  return NextResponse.json({ ok: true, ...stats });
}
