import { registerJob } from '../scheduler.ts';
import { dueReminders, listTasks, markRemindersSent } from '../teamTasks.ts';
import { notifyKeys } from '../workerPush.ts';

export async function runTaskReminders(now = Date.now()) {
  const sent: Array<{ taskId: string; reminderId: string }> = [];
  for (const { task, reminder, to } of dueReminders(await listTasks(), now)) {
    const own = task.kind === 'personal';
    try {
      await notifyKeys([to], {
        title: own ? 'Напоминание о задаче' : 'Напоминание: задача не выполнена', body: task.title,
        url: own ? `/admin/tasks?task=${task.id}` : `/worker?tab=tasks&task=${task.id}`, tag: `task-${task.id}`,
      }, `task:${task.id}:reminder:${reminder.id}`, { category: 'team-tasks' });
      sent.push({ taskId: task.id, reminderId: reminder.id });
    } catch {
    }
  }
  await markRemindersSent(sent, now);
}

export function registerTeamJobs() {
  registerJob('team:task-reminders', 60_000, () => runTaskReminders());
}
