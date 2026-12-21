import { randomUUID } from 'node:crypto';
import { adminAccountsPublic, type StaffMember } from './adminAccounts.ts';
import type { AdminRole } from './adminRoles.ts';
import { readJson, updateJson } from './jsonStore.ts';
import { listWorkers } from './workers.ts';

const FILE = 'team-tasks.json';
const MAX_TITLE = 120;
const MAX_DESCRIPTION = 2000;
const MAX_REASON = 500;
const MAX_ACTIVE = 500;
const MAX_DONE = 500;
const MAX_REMINDERS = 10;
const MAX_REMINDER_AHEAD = 366 * 24 * 60 * 60 * 1000;

export type TaskReminder = { id: string; at: number; sentAt: number | null };

export type TeamTask = {
  id: string;
  title: string;
  description: string;
  createdBy: { key: string; name: string; role: AdminRole };
  toAdmin: string;
  assignee: string | null;
  assigneeName: string | null;
  assignedBy: string | null;
  status: 'new' | 'assigned' | 'done';
  problem: { reason: string; at: number; by: string } | null;
  createdAt: number;
  assignedAt: number | null;
  doneAt: number | null;
  kind?: 'personal';
  reminders?: TaskReminder[];
};

export class TaskError extends Error {
  readonly status: 400 | 403 | 404;
  constructor(message: string, status: 400 | 403 | 404) {
    super(message);
    this.status = status;
  }
}

const isOwnerLevel = (role: AdminRole) => role === 'owner' || role === 'director';

const cleanText = (value: unknown, max: number, label: string, { multiline = false, required = false } = {}) => {
  const text = typeof value === 'string'
    ? value.replace(/\r\n?/g, '\n').replace(multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, multiline ? '' : ' ').trim()
    : '';
  if (required && !text) throw new TaskError(`Заполните поле «${label}».`, 400);
  if (text.length > max) throw new TaskError(`Поле «${label}» длиннее ${max} символов.`, 400);
  return text;
};

const readTasks = async () => {
  const stored = await readJson<TeamTask[]>(FILE, []);
  return Array.isArray(stored) ? stored : [];
};

export const listTasks = readTasks;

const prune = (list: TeamTask[]) => {
  const done = list.filter((task) => task.status === 'done').sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, MAX_DONE);
  const keep = new Set(done.map((task) => task.id));
  return list.filter((task) => task.status !== 'done' || keep.has(task.id));
};

function mutateTask(id: string, change: (task: TeamTask) => void): Promise<TeamTask> {
  return updateJson<TeamTask[], TeamTask>(FILE, [], (list) => {
    const task = (Array.isArray(list) ? list : []).find((item) => item.id === id);
    if (!task) throw new TaskError('Задача не найдена.', 404);
    change(task);
    const next = prune(list);
    list.splice(0, list.length, ...next);
    return { ...task };
  });
}

const isPersonal = (task: TeamTask) => task.kind === 'personal';

function assertManage(by: StaffMember, task: TeamTask) {
  if (by.role !== 'admin' || (isPersonal(task) && task.createdBy.key !== by.key)) throw new TaskError('Недостаточно прав.', 403);
}

export async function createTask(
  by: StaffMember,
  input: { toAdmin?: string; title: string; description: string; personal?: boolean; workerId?: string },
  now = Date.now(),
): Promise<TeamTask> {
  if (!isOwnerLevel(by.role) && by.role !== 'admin') throw new TaskError('Недостаточно прав.', 403);
  const title = cleanText(input?.title, MAX_TITLE, 'Название', { required: true });
  const description = cleanText(input?.description, MAX_DESCRIPTION, 'Описание', { multiline: true });
  const base = { id: randomUUID(), title, description, createdBy: { key: by.key, name: by.name, role: by.role }, problem: null, createdAt: now, doneAt: null };
  let task: TeamTask;
  if (by.role === 'admin') {
    if (input?.personal) {
      task = { ...base, kind: 'personal', toAdmin: by.login, assignee: null, assigneeName: null, assignedBy: null, status: 'assigned', assignedAt: null };
    } else {
      const worker = (await listWorkers()).find((item) => item.id === input?.workerId && !item.disabled);
      if (!worker) throw new TaskError('Выберите работника.', 400);
      task = { ...base, toAdmin: by.login, assignee: worker.id, assigneeName: worker.name, assignedBy: by.name, status: 'assigned', assignedAt: now };
    }
  } else {
    const toAdmin = typeof input?.toAdmin === 'string' ? input.toAdmin : '';
    if (!adminAccountsPublic().some((account) => account.role === 'admin' && account.login === toAdmin)) {
      throw new TaskError('Выберите администратора.', 400);
    }
    task = { ...base, toAdmin, assignee: null, assigneeName: null, assignedBy: null, status: 'new', assignedAt: null };
  }
  await updateJson<TeamTask[]>(FILE, [], (list) => {
    if (!Array.isArray(list)) throw new TaskError('Хранилище задач повреждено.', 400);
    if (list.filter((item) => item.status !== 'done').length >= MAX_ACTIVE) throw new TaskError('Слишком много активных задач.', 400);
    list.push(task);
  });
  return task;
}

export async function assignTask(by: StaffMember, id: string, workerId: string, now = Date.now()): Promise<TeamTask> {
  if (by.role !== 'admin') throw new TaskError('Недостаточно прав.', 403);
  const worker = (await listWorkers()).find((item) => item.id === workerId && !item.disabled);
  if (!worker) throw new TaskError('Работник не найден.', 400);
  return mutateTask(id, (task) => {
    assertManage(by, task);
    if (isPersonal(task)) throw new TaskError('Свою задачу нельзя назначить работнику.', 400);
    if (task.status === 'done') throw new TaskError('Задача уже выполнена.', 400);
    Object.assign(task, { assignee: worker.id, assigneeName: worker.name, assignedBy: by.name, status: 'assigned', assignedAt: now });
  });
}

export async function markProblem(by: StaffMember, id: string, reason: string, now = Date.now()): Promise<TeamTask> {
  if (by.role !== 'admin') throw new TaskError('Недостаточно прав.', 403);
  const clean = cleanText(reason, MAX_REASON, 'Причина', { multiline: true });
  return mutateTask(id, (task) => {
    assertManage(by, task);
    if (task.status === 'done') throw new TaskError('Задача уже выполнена.', 400);
    task.problem = { reason: clean, at: now, by: by.name };
  });
}

export async function completeTask(by: StaffMember, id: string, now = Date.now()): Promise<TeamTask> {
  if (by.role !== 'admin') throw new TaskError('Недостаточно прав.', 403);
  return mutateTask(id, (task) => {
    assertManage(by, task);
    if (task.status === 'done') throw new TaskError('Задача уже выполнена.', 400);
    task.status = 'done';
    task.doneAt = now;
    if (task.reminders) task.reminders = task.reminders.filter((item) => item.sentAt);
  });
}

export const reminderRecipient = (task: TeamTask) => (isPersonal(task) ? task.createdBy.key : task.assignee);

export async function addReminder(by: StaffMember, id: string, at: number, now = Date.now()): Promise<TeamTask> {
  if (by.role !== 'admin') throw new TaskError('Недостаточно прав.', 403);
  if (!Number.isFinite(at) || at <= now) throw new TaskError('Выберите время в будущем.', 400);
  if (at > now + MAX_REMINDER_AHEAD) throw new TaskError('Напоминание можно поставить не дальше чем на год.', 400);
  return mutateTask(id, (task) => {
    assertManage(by, task);
    if (task.status === 'done') throw new TaskError('Задача уже выполнена.', 400);
    if (!reminderRecipient(task)) throw new TaskError('Сначала назначьте исполнителя.', 400);
    const pending = (task.reminders ?? []).filter((item) => !item.sentAt);
    if (pending.length >= MAX_REMINDERS) throw new TaskError(`Не больше ${MAX_REMINDERS} напоминаний на задачу.`, 400);
    if (pending.some((item) => item.at === at)) throw new TaskError('Напоминание на это время уже есть.', 400);
    task.reminders = [...(task.reminders ?? []), { id: randomUUID(), at, sentAt: null }].sort((a, b) => a.at - b.at);
  });
}

export async function removeReminder(by: StaffMember, id: string, reminderId: string): Promise<TeamTask> {
  if (by.role !== 'admin') throw new TaskError('Недостаточно прав.', 403);
  return mutateTask(id, (task) => {
    assertManage(by, task);
    const next = (task.reminders ?? []).filter((item) => item.id !== reminderId || item.sentAt);
    if (next.length === (task.reminders ?? []).length) throw new TaskError('Напоминание не найдено.', 404);
    task.reminders = next;
  });
}

export async function taskToNudge(by: StaffMember, id: string): Promise<TeamTask> {
  const task = (await readTasks()).find((item) => item.id === id);
  if (!task) throw new TaskError('Задача не найдена.', 404);
  assertManage(by, task);
  if (task.status === 'done') throw new TaskError('Задача уже выполнена.', 400);
  if (isPersonal(task) || !task.assignee) throw new TaskError('Напомнить можно только назначенному работнику.', 400);
  return task;
}

export function dueReminders(tasks: TeamTask[], now: number) {
  return tasks.flatMap((task) => {
    const to = reminderRecipient(task);
    if (task.status === 'done' || !to) return [];
    return (task.reminders ?? []).filter((item) => !item.sentAt && item.at <= now).map((reminder) => ({ task, reminder, to }));
  });
}

export async function markRemindersSent(ids: Array<{ taskId: string; reminderId: string }>, now = Date.now()) {
  if (!ids.length) return;
  await updateJson<TeamTask[]>(FILE, [], (list) => {
    for (const { taskId, reminderId } of ids) {
      const reminder = list.find((task) => task.id === taskId)?.reminders?.find((item) => item.id === reminderId);
      if (reminder && !reminder.sentAt) reminder.sentAt = now;
    }
  });
}

export type TaskView = Omit<TeamTask, 'toAdmin' | 'createdBy'> & { toAdmin?: string; createdBy: { key?: string; name: string; role: AdminRole } };
export const taskForViewer = (task: TeamTask, viewer: { role: AdminRole }): TaskView => {
  if (viewer.role !== 'worker') return task;
  const { toAdmin: _toAdmin, createdBy: { key: _key, ...createdBy }, reminders: _reminders, ...rest } = task;
  return { ...rest, createdBy };
};

const split = (list: TeamTask[]) => ({
  active: list.filter((task) => task.status !== 'done').sort((a, b) => b.createdAt - a.createdAt),
  history: list.filter((task) => task.status === 'done').sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)),
});

export function visibleTasks(viewer: StaffMember, tasks: TeamTask[]): {
  active: TeamTask[]; history: TeamTask[]; personal?: { active: TeamTask[]; history: TeamTask[] };
} {
  const team = tasks.filter((task) => !isPersonal(task));
  if (viewer.role === 'admin') {
    return { ...split(team), personal: split(tasks.filter((task) => isPersonal(task) && task.createdBy.key === viewer.key)) };
  }
  return split(team.filter((task) =>
    viewer.role === 'worker' ? task.assignee === viewer.key
      : isOwnerLevel(viewer.role) ? task.createdBy.key === viewer.key : false));
}
