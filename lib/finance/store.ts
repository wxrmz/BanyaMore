import { readJson, updateJson } from '../jsonStore.ts';
import { EMPTY_MAPPING_STORE, type FinanceMappingStore } from './engine.ts';
import { applyMappingAction, normalizeMappingStore, type MappingAction } from './mappingActions.ts';

const MAPPING_FILE = 'finance-mapping.json';
const SYNC_FILE = 'finance-sync.json';

export async function readFinanceMapping(): Promise<FinanceMappingStore> {
  return normalizeMappingStore(await readJson<unknown>(MAPPING_FILE, EMPTY_MAPPING_STORE));
}

export function updateFinanceMapping(action: MappingAction): Promise<string | null> {
  return updateJson<Record<string, unknown>, string | null>(MAPPING_FILE, { ...EMPTY_MAPPING_STORE }, (raw) => {
    const store = normalizeMappingStore(raw);
    const error = applyMappingAction(store, action);
    if (error) return error;
    store.updatedAt = new Date().toISOString();
    for (const key of Object.keys(raw)) delete raw[key];
    Object.assign(raw, store);
    return null;
  });
}

export type FinanceSyncState = { lastSuccessAt: string | null };

export const readFinanceSync = () => readJson<FinanceSyncState>(SYNC_FILE, { lastSuccessAt: null });

export const markFinanceSync = (at: string) => updateJson<FinanceSyncState>(SYNC_FILE, { lastSuccessAt: null }, (state) => {
  state.lastSuccessAt = at;
});
