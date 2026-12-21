import { WORKER_PUSH_FILE as FILE, type WorkerPushRecord } from './workerSubscriptions.ts';
import { adminAccountLogins, adminAccountsPublic, type StaffMember } from './adminAccounts.ts';
import type { WorkerPermissions } from './adminRoles.ts';
import { logNotification, wasSent } from './notificationLog.ts';
import { sendPush, type PushOptions, type PushPayload } from './push.ts';
import { readJson, updateJson } from './jsonStore.ts';
import { listWorkers } from './workers.ts';

const MAX_KEYS = 500;
const MAX_KEY_LENGTH = 200;

type NotifyOptions = PushOptions & { source?: 'auto' | 'manual' | 'scheduled'; category?: string };
type NotifyResult = { skipped: boolean; sent: number; failed: number };

export async function listStaff(): Promise<StaffMember[]> {
  const admins = adminAccountsPublic()
    .filter((account) => account.role === 'admin' || account.role === 'owner' || account.role === 'director')
    .map((account) => ({ key: `admin:${account.login}`, login: account.login, role: account.role, name: account.name }));
  const workers = (await listWorkers())
    .filter((worker) => !worker.disabled)
    .map((worker) => ({ key: worker.id, login: worker.login, role: 'worker' as const, name: worker.name }));
  return [...admins, ...workers];
}

export async function notifyKeys(
  keys: string[],
  payload: PushPayload,
  dedupeKey?: string,
  options: NotifyOptions = {},
): Promise<NotifyResult> {
  if (dedupeKey && (await wasSent(dedupeKey))) return { skipped: true, sent: 0, failed: 0 };

  const workers = await listWorkers();
  const admins = adminAccountLogins().map((login) => `admin:${login}`);
  const existing = new Set([...workers.map((worker) => worker.id), ...admins]);
  const disabled = new Set(workers.filter((worker) => worker.disabled).map((worker) => worker.id));
  const recipients = new Set((Array.isArray(keys) ? keys : [])
    .slice(0, MAX_KEYS)
    .filter((key) => typeof key === 'string' && key.length <= MAX_KEY_LENGTH && existing.has(key) && !disabled.has(key)));
  const records = await readJson<WorkerPushRecord[]>(FILE, []);
  const targets = (Array.isArray(records) ? records : []).filter((item) => recipients.has(item.workerId));

  const { category, source, ...pushOptions } = options;
  const results = await sendPush(targets.map((item) => item.subscription), payload, pushOptions);
  const remove = new Set(results.filter((result) => result.gone).map((result) => result.endpoint));
  const orphaned = (Array.isArray(records) ? records : []).some((item) => !existing.has(item.workerId));

  if (remove.size || orphaned) {
    await updateJson<WorkerPushRecord[]>(FILE, [], (list) => {
      const next = (Array.isArray(list) ? list : []).filter(
        (item) => existing.has(item.workerId) && !remove.has(item.subscription?.endpoint),
      );
      list.splice(0, list.length, ...next);
    });
  }

  const sent = results.filter((result) => result.ok).length;
  const failed = results.length - sent;
  await logNotification({
    audience: 'worker',
    channel: 'push',
    category: category ?? 'staff',
    title: payload.title,
    body: payload.body,
    url: payload.url,
    dedupeKey,
    sent,
    failed,
    source: source ?? 'auto',
  });
  return { skipped: false, sent, failed };
}

export async function notifyWorkers(
  permission: keyof WorkerPermissions | 'all' | 'admins',
  payload: PushPayload,
  dedupeKey?: string,
  options: PushOptions & { source?: 'auto' | 'manual' | 'scheduled'; workerIds?: string[] } = {},
): Promise<NotifyResult> {
  const { workerIds, ...rest } = options;
  const keys = permission === 'admins'
    ? adminAccountLogins().map((login) => `admin:${login}`)
    : (await listWorkers()).filter((worker) => !worker.disabled
      && (permission === 'all' || worker.permissions[permission])
      && (!workerIds || workerIds.includes(worker.id))).map((worker) => worker.id);
  return notifyKeys(keys, payload, dedupeKey, { ...rest, category: permission });
}
