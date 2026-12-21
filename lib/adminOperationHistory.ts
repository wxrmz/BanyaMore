import { readJson, updateJson } from './jsonStore.ts';

export type OperationHistoryEntry = {
  key: string;
  action: string;
  entityId: number;
  actor: string;
  at: string;
  fields: Record<string, string | number>;
};

const FILE = 'admin-operation-history.json';
type Store = { entries: OperationHistoryEntry[] };

export async function logAdminOperation(entry: Omit<OperationHistoryEntry, 'at'>) {
  await updateJson<Store>(FILE, { entries: [] }, (store) => {
    if (!store.entries.some((saved) => saved.key === entry.key)) {
      store.entries.unshift({ ...entry, at: new Date().toISOString() });
    }
  });
}

export async function listAdminOperations(offset: number, limit: number) {
  const { entries } = await readJson<Store>(FILE, { entries: [] });
  return { entries: entries.slice(offset, offset + limit), more: entries.length > offset + limit };
}
