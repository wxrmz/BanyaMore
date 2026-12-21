export const inputClass = 'mt-2 block h-12 w-full rounded-lg border border-[#d6a15f]/35 bg-[#0f0c09] px-4 text-base font-semibold text-[#f4eee4] outline-none transition [color-scheme:dark] focus:border-[#d6a15f]';
export const textareaClass = 'mt-2 block w-full rounded-lg border border-[#d6a15f]/35 bg-[#0f0c09] px-4 py-3 text-base font-semibold text-[#f4eee4] outline-none transition focus:border-[#d6a15f]';
export const labelClass = 'text-sm font-bold uppercase tracking-[0.12em] text-[#b9aea0]';
export const primaryButton = 'inline-flex min-h-[48px] items-center justify-center rounded-lg border border-[#d6a15f] bg-[#d6a15f] px-5 text-[13px] font-extrabold uppercase tracking-[0.12em] text-[#15110d] transition hover:-translate-y-0.5 disabled:pointer-events-none disabled:opacity-55';
export const secondaryButton = 'inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#d6a15f]/50 px-4 text-[13px] font-extrabold uppercase tracking-[0.1em] text-[#f4eee4] transition hover:border-[#d6a15f] hover:bg-[#d6a15f]/10 disabled:pointer-events-none disabled:opacity-55';
export const dangerButton = `${secondaryButton} border-[#e07a5f]/60 text-[#f0a08a] hover:border-[#e07a5f] hover:bg-[#e07a5f]/10`;
export const cardClass = 'rounded-lg border border-[#d6a15f]/35 bg-[#15110d] p-5 sm:p-6';
export const eyebrowClass = 'text-[13px] font-extrabold uppercase tracking-[0.18em] text-[#d6a15f]';

export async function adminApi<T = Record<string, unknown>>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) }, cache: 'no-store' });
  const payload = (await response.json().catch(() => ({}))) as T & { ok?: boolean; message?: string };
  if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось выполнить запрос.');
  return payload;
}

export async function uploadImage(file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new Error('Файл больше 5 МБ.');
  const payload = await adminApi<{ url: string }>('/api/admin/client-app/upload', { method: 'POST', body: file, headers: { 'Content-Type': file.type || 'application/octet-stream' } });
  return payload.url;
}

export const formatDateTime = (iso?: string) =>
  iso ? new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Vladivostok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—';

export const CATEGORY_NAMES: Record<string, string> = { windows: 'Свободные окна', events: 'Мероприятия', news: 'Новости', offers: 'Акции' };
export const SOURCE_NAMES: Record<string, string> = { auto: 'авто', manual: 'вручную', scheduled: 'по расписанию' };
