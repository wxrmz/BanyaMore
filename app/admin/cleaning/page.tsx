'use client';

import { FormEvent, useEffect, useState } from 'react';
import AdminGate from '@/components/admin/AdminGate';
import CleaningBoard from '@/components/admin/CleaningBoard';

type Settings = {
  baths: Array<{ id: string; title: string; durationMinutes: number }>;
};

const inputClass = 'mt-2 block h-12 w-full rounded-lg border border-[#d6a15f]/35 bg-[#0f0c09] px-4 text-base font-semibold text-[#f4eee4] outline-none transition focus:border-[#d6a15f]';
const labelClass = 'text-sm font-bold uppercase tracking-[0.12em] text-[#b9aea0]';
const primaryButton = 'inline-flex min-h-[48px] items-center justify-center rounded-lg border border-[#d6a15f] bg-[#d6a15f] px-5 text-[13px] font-extrabold uppercase tracking-[0.12em] text-[#15110d] transition hover:-translate-y-0.5 disabled:pointer-events-none disabled:opacity-55';
const cardClass = 'rounded-lg border border-[#d6a15f]/35 bg-[#15110d] p-5 sm:p-6';

function SettingsForm() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/admin/cleaning/settings', { cache: 'no-store' })
      .then((response) => response.json() as Promise<Settings & { ok?: boolean; message?: string }>)
      .then((payload) => (payload.ok ? setSettings(payload) : setMessage(payload.message || 'Не удалось загрузить настройки.')))
      .catch(() => setMessage('Не удалось загрузить настройки.'));
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/cleaning/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          durations: Object.fromEntries(settings.baths.map((bath) => [bath.id, bath.durationMinutes])),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as Settings & { ok?: boolean; message?: string };
      if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось сохранить.');
      setSettings(payload);
      setMessage('Сохранено.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Ошибка.');
    } finally {
      setBusy(false);
    }
  }

  const number = (value: string) => (value === '' ? 0 : Number(value));
  return (
    <form onSubmit={save} className={cardClass}>
      <p className="text-[13px] font-extrabold uppercase tracking-[0.18em] text-[#d6a15f]">Настройки уборки</p>
      {settings ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {settings.baths.map((bath) => (
            <label key={bath.id} className="block">
              <span className={labelClass}>{bath.title}, мин</span>
              <input
                type="number"
                min={5}
                max={240}
                inputMode="numeric"
                value={bath.durationMinutes}
                onChange={(event) => setSettings({
                  ...settings,
                  baths: settings.baths.map((item) => (item.id === bath.id ? { ...item, durationMinutes: number(event.target.value) } : item)),
                })}
                className={inputClass}
              />
            </label>
          ))}
        </div>
      ) : null}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p aria-live="polite" className="min-h-[24px] text-sm font-semibold text-[#f0b45e]">{message}</p>
        <button type="submit" disabled={busy || !settings} className={primaryButton}>{busy ? 'Сохранение...' : 'Сохранить'}</button>
      </div>
    </form>
  );
}

export default function AdminCleaningPage() {
  return (
    <AdminGate roles={['owner', 'director', 'admin']}>
      {(identity) => (
        <div className="mx-auto grid w-full max-w-5xl gap-6">
          <h1 className="text-2xl font-extrabold sm:text-3xl">Уборка бань</h1>
          <CleaningBoard summary />
          {identity.role === 'owner' || identity.role === 'director' ? <SettingsForm /> : null}
        </div>
      )}
    </AdminGate>
  );
}
