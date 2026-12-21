'use client';

import { useEffect, useState } from 'react';

export type BathChoice = { id: string; title: string; staffId: number; tariffs: { label: string; serviceId: number }[] };
export type Mutation = (body: Record<string, unknown>) => Promise<void>;
export type CartItem = { kind: 'service' | 'kitchen' | 'good'; title: string; quantity: number; price: number; payload: Record<string, unknown> };
export const panel = 'min-w-0 rounded-lg border border-[#d6a15f]/30 bg-[#15110d] p-4';
const endpoint = '/api/admin/yclients/workbench';
export const statusLabels: Record<number, { title: string; color: string }> = {
  0: { title: 'Ожидание', color: '#86dfc6' },
  2: { title: 'Подтвердил', color: '#c9a7e3' },
  1: { title: 'Пришёл', color: '#fdba74' },
  [-1]: { title: 'Не пришёл', color: '#fca5a5' },
};

export async function workbench<T>(query: Record<string, string>, options?: RequestInit): Promise<T> {
  const response = await fetch(`${endpoint}?${new URLSearchParams(query)}`, { cache: 'no-store', ...options });
  const payload = await response.json().catch(() => ({}));
  if (!payload.message && response.status >= 500) throw new Error(options?.method === 'POST'
    ? `Сервер не дождался ответа YCLIENTS (код ${response.status}). Операция могла пройти: обновите данные и проверьте, прежде чем повторять.`
    : `Сервер не дождался ответа YCLIENTS (код ${response.status}). Обновите через минуту.`);
  if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось загрузить данные YCLIENTS.');
  return payload.data;
}

export const mutateWorkbench = <T,>(body: Record<string, unknown>) => workbench<T>({}, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export function useWorkbench<T>(query: Record<string, string> | null, update = 0, delay = 0) {
  const key = query ? new URLSearchParams(query).toString() : '';
  const [result, setResult] = useState<{ key: string; update: number; data?: T; error?: string }>();
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      workbench<T>(Object.fromEntries(new URLSearchParams(key)), { signal: controller.signal })
        .then((data) => { if (!controller.signal.aborted) setResult({ key, update, data }); })
        .catch((cause: Error) => { if (!controller.signal.aborted) setResult({ key, update, error: cause.message }); });
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, update, delay]);
  return result?.key === key ? { ...result, loading: result.update !== update } : { loading: Boolean(key) };
}

const formatter = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Vladivostok', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const clock = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Vladivostok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vladivostok', year: 'numeric', month: '2-digit', day: '2-digit' });
export const timeValue = (ms: number) => clock.format(ms);
export const dateValue = (ms: number) => day.format(ms);
export const vladDateTime = (ms: number | string) => {
  const value = typeof ms === 'number' ? ms : Date.parse(ms.replace(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/, '$1T$2+10:00')
    .replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isFinite(value) ? formatter.format(value) : '—';
};
export const intervalLabel = (start: number, end: number) =>
  dateValue(start) === dateValue(end) ? `${timeValue(start)}–${timeValue(end)}` : `${vladDateTime(start)} — ${vladDateTime(end)}`;

const normalizeTitle = (s: string) => s.trim().toLowerCase().replaceAll('ё', 'е');
export const catalogMatches = <T extends { title: string }>(items: T[], query: string) =>
  items.filter(item => normalizeTitle(item.title).includes(normalizeTitle(query)));

export async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return true; } catch {}
  }
  const element = document.createElement('textarea');
  element.value = value;
  element.style.position = 'fixed';
  element.style.opacity = '0';
  document.body.append(element);
  element.select();
  try { return document.execCommand('copy'); } finally { element.remove(); }
}

export function phoneText(value: string) {
  const phone = value.trim();
  if (!/^\d{10,15}$/.test(phone)) return phone;
  return phone.length === 11 && phone.startsWith('8') ? `+7${phone.slice(1)}` : `+${phone}`;
}
