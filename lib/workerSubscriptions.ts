import { isValidSubscription, type PushSubscriptionJSON } from './push.ts';
import { updateJson } from './jsonStore.ts';

export type WorkerPushRecord = {
  workerId: string;
  subscription: PushSubscriptionJSON;
  createdAt: string;
  userAgent: string;
};

export const WORKER_PUSH_FILE = 'worker-push.json';
const MAX_PER_WORKER = 10;
const MAX_TOTAL = 2_000;

export async function subscribeWorker(workerId: string, sub: PushSubscriptionJSON, ua: string | null | undefined): Promise<void> {
  if (!isValidSubscription(sub)) throw new Error('Invalid push subscription.');
  const record: WorkerPushRecord = {
    workerId,
    subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
    createdAt: new Date().toISOString(),
    userAgent: (ua ?? '').slice(0, 200),
  };

  await updateJson<WorkerPushRecord[]>(WORKER_PUSH_FILE, [], (list) => {
    const kept = (Array.isArray(list) ? list : []).filter((item) => item.subscription?.endpoint !== sub.endpoint);
    kept.push(record);
    const own = kept.filter((item) => item.workerId === workerId);
    const drop = new Set(own.slice(0, Math.max(0, own.length - MAX_PER_WORKER)));
    const next = kept.filter((item) => !drop.has(item)).slice(-MAX_TOTAL);
    list.splice(0, list.length, ...next);
  });
}

export async function removeWorkerSubscriptions(workerId: string): Promise<void> {
  await updateJson<WorkerPushRecord[]>(WORKER_PUSH_FILE, [], (list) => {
    const next = (Array.isArray(list) ? list : []).filter((item) => item.workerId !== workerId);
    list.splice(0, list.length, ...next);
  });
}

export async function unsubscribeWorker(endpoint: string, workerId: string): Promise<void> {
  if (typeof endpoint !== 'string' || !endpoint) return;
  await updateJson<WorkerPushRecord[]>(WORKER_PUSH_FILE, [], (list) => {
    const next = (Array.isArray(list) ? list : []).filter(
      (item) => item.subscription?.endpoint !== endpoint || item.workerId !== workerId,
    );
    list.splice(0, list.length, ...next);
  });
}
