import { shiftIsoDate } from '../adminDateRange.ts';
import { vladivostokDate } from '../vladivostokTime.ts';
import { bathDefinitions, YCLIENTS_COMPANY_ID } from '../yclientsConfig.ts';
import { bathRevenueRowById } from '../yclientsFinanceConfig.ts';
import { fetchPages, yclientsRequest } from '../yclientsApi.ts';
import { getKppByRecord } from '../yclientsReports.ts';
import { buildFinanceReport, resolveMapping, type FinanceRecord, type FinanceReport, type FinanceTx } from './engine.ts';
import { markFinanceSync, readFinanceMapping } from './store.ts';

type Loaded = { transactions: FinanceTx[]; records: Map<number, FinanceRecord>; fetchedAt: string; kpp: Parameters<typeof buildFinanceReport>[0]['kpp']; warnings: string[] };
type CacheEntry = { expiresAt: number; promise: Promise<Loaded> };

const globalCache = globalThis as typeof globalThis & { __banyaMoreFinanceCache?: Map<string, CacheEntry> };
const cache = globalCache.__banyaMoreFinanceCache ?? new Map<string, CacheEntry>();
globalCache.__banyaMoreFinanceCache = cache;

const MAX_RECORD_LOOKUPS = 150;

const chunks = (from: string, to: string, size: number) => {
  const result: Array<[string, string]> = [];
  for (let cursor = from; cursor <= to; cursor = shiftIsoDate(cursor, size)) {
    const end = shiftIsoDate(cursor, size - 1);
    result.push([cursor, end < to ? end : to]);
  }
  return result;
};

async function fetchFinanceData(from: string, to: string): Promise<Loaded> {
  const force = { force: true };
  const transactions: FinanceTx[] = [];
  const records: FinanceRecord[] = [];
  for (const [start, end] of chunks(from, to, 92)) {
    transactions.push(...await fetchPages<FinanceTx>((page, count) => `/transactions/${YCLIENTS_COMPANY_ID}?${new URLSearchParams({
      page: String(page), count: String(count), start_date: start, end_date: end, deleted: '0',
    })}`, 1000, force));
    records.push(...await fetchPages<FinanceRecord>((page, count) => `/records/${YCLIENTS_COMPANY_ID}?${new URLSearchParams({
      page: String(page), count: String(count), start_date: start, end_date: end,
    })}`, 200, force));
  }
  const byId = new Map(records.map((record) => [Number(record.id), record]));
  const periodRecords = [...byId.values()];
  const missing = [...new Set(transactions
    .filter((tx) => tx.sold_item_type === 'goods_transaction' || (!tx.sold_item_type && Number(tx.expense?.id) === 8))
    .map((tx) => Number(tx.record_id))
    .filter((id) => id > 0 && !byId.has(id)))].slice(0, MAX_RECORD_LOOKUPS);
  const extra = await Promise.allSettled(missing.map((id) => yclientsRequest<FinanceRecord>(`/record/${YCLIENTS_COMPANY_ID}/${id}`, undefined, force)));
  extra.forEach((result) => {
    if (result.status === 'fulfilled' && result.value?.id) byId.set(Number(result.value.id), result.value);
  });
  const rowByStaff = new Map(bathDefinitions.map((bath) => [bath.staffId, bathRevenueRowById[bath.id]]));
  const visits = periodRecords.filter((record) => record.id && record.datetime && !record.deleted
    && Number(record.attendance ?? record.visit_attendance) !== -1 && rowByStaff.has(Number(record.staff_id)));
  const checks = await getKppByRecord(visits, { from, to }, true);
  const kpp = visits.flatMap((record) => (checks.amounts.get(Number(record.id)) ?? []).map((amount) => ({
    recordId: Number(record.id), visitId: Number(record.visit_id), date: record.datetime ?? '', amount,
    revenueRow: rowByStaff.get(Number(record.staff_id))!,
  })));
  return { transactions, records: byId, fetchedAt: new Date().toISOString(), kpp, warnings: checks.issues.map((issue) => issue.message) };
}

export async function loadFinanceData(from: string, to: string, force = false): Promise<Loaded> {
  const key = `${from}|${to}`;
  const now = Date.now();
  for (const [cacheKey, entry] of cache) if (entry.expiresAt <= now) cache.delete(cacheKey);
  const cached = cache.get(key);
  if (cached && !force) return cached.promise;
  const ttl = to < vladivostokDate() ? 5 * 60_000 : 60_000;
  const promise = fetchFinanceData(from, to).then(async (loaded) => {
    if (loaded.warnings.length) {
      if (cache.get(key)?.promise === promise) cache.delete(key);
    } else {
      await markFinanceSync(loaded.fetchedAt).catch(() => undefined);
    }
    return loaded;
  });
  promise.catch(() => { if (cache.get(key)?.promise === promise) cache.delete(key); });
  cache.set(key, { expiresAt: now + ttl, promise });
  while (cache.size > 24) cache.delete(cache.keys().next().value as string);
  return promise;
}

export async function getFinanceReport(from: string, to: string, force = false): Promise<{ report: FinanceReport; fetchedAt: string }> {
  const [data, store] = await Promise.all([loadFinanceData(from, to, force), readFinanceMapping()]);
  const report = buildFinanceReport({ from, to, ...data, mapping: resolveMapping(store) });
  return {
    report,
    fetchedAt: data.fetchedAt,
  };
}


export function invalidateFinanceData() {
  cache.clear();
}
