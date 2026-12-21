'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import type { WindowSettings } from '@/lib/clientWindows';
import { BATH_IDS, BATH_NAMES, formatDayLabel, formatDuration, formatWindowEnd, type FreeWindow } from '@/lib/freeWindows';
import { vladivostokDate } from '@/lib/vladivostokTime';
import { HistoryTable, type HistoryEntry } from '@/components/admin/AdminClientNotifications';
import { adminApi, cardClass, eyebrowClass, inputClass, labelClass, primaryButton, secondaryButton } from '@/components/admin/adminClientShared';

type Payload = { settings: WindowSettings; windows: FreeWindow[] | null; history: HistoryEntry[] };

export default function AdminClientWindows() {
  const [data, setData] = useState<Payload | null>(null);
  const [settings, setSettings] = useState<WindowSettings | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const payload = await adminApi<Payload>('/api/admin/client-app/windows');
      setData(payload);
      setSettings((current) => current ?? payload.settings);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось загрузить.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    setBusy('settings');
    setMessage('');
    try {
      const payload = await adminApi<{ settings: WindowSettings }>('/api/admin/client-app/windows', { method: 'PUT', body: JSON.stringify(settings) });
      setSettings(payload.settings);
      setMessage('Настройки сохранены.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось сохранить.');
    } finally {
      setBusy('');
    }
  }

  async function send(window: FreeWindow) {
    if (!globalThis.confirm(`Отправить уведомление об окне: ${BATH_NAMES[window.bathId]}, ${window.date} ${window.start}?`)) return;
    setBusy(window.key);
    setMessage('');
    try {
      const result = await adminApi<{ recipients: number; sent: number; failed: number }>('/api/admin/client-app/windows', { method: 'POST', body: JSON.stringify({ key: window.key }) });
      setMessage(`Подходящих подписчиков: ${result.recipients}, доставлено ${result.sent}, ошибок ${result.failed}.`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось отправить.');
    } finally {
      setBusy('');
    }
  }

  if (!data || !settings) return <p className="text-[#b9aea0]">{message || 'Загрузка…'}</p>;
  const today = vladivostokDate();
  const set = <K extends keyof WindowSettings>(key: K, value: WindowSettings[K]) => setSettings({ ...settings, [key]: value });

  return (
    <div className="grid gap-6">
      <form onSubmit={save} className={cardClass}>
        <p className={eyebrowClass}>Автоматические уведомления о свободных окнах</p>
        <label className="mt-4 inline-flex min-h-[44px] items-center gap-3 text-base font-bold">
          <input type="checkbox" checked={settings.enabled} onChange={(event) => set('enabled', event.target.checked)} className="h-5 w-5 accent-[#d6a15f]" />
          Включены
        </label>
        <div className="mt-3">
          <span className={labelClass}>Бани</span>
          <div className="mt-2 flex flex-wrap gap-4">
            {BATH_IDS.map((id) => (
              <label key={id} className="inline-flex min-h-[44px] items-center gap-2 font-bold">
                <input
                  type="checkbox"
                  checked={settings.baths.includes(id)}
                  onChange={(event) => set('baths', event.target.checked ? [...settings.baths, id] : settings.baths.filter((bath) => bath !== id))}
                  className="h-5 w-5 accent-[#d6a15f]"
                />
                {BATH_NAMES[id]}
              </label>
            ))}
          </div>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className={labelClass}>Окно не короче, мин</span>
            <input type="number" min={120} max={720} step={30} value={settings.minDurationMinutes} onChange={(event) => set('minDurationMinutes', Number(event.target.value))} className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Дней вперёд</span>
            <input type="number" min={1} max={14} value={settings.daysAhead} onChange={(event) => set('daysAhead', Number(event.target.value))} className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Не больше в сутки на гостя</span>
            <input type="number" min={1} max={10} value={settings.dailyCap} onChange={(event) => set('dailyCap', Number(event.target.value))} className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Тихие часы с</span>
            <input type="time" value={settings.quietStart} onChange={(event) => set('quietStart', event.target.value)} className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>до</span>
            <input type="time" value={settings.quietEnd} onChange={(event) => set('quietEnd', event.target.value)} className={inputClass} />
          </label>
        </div>
        <label className="mt-4 inline-flex min-h-[44px] items-center gap-3 font-bold">
          <input type="checkbox" checked={settings.onlySudden} onChange={(event) => set('onlySudden', event.target.checked)} className="h-5 w-5 accent-[#d6a15f]" />
          Только внезапно освободившиеся окна (отмена или перенос брони)
        </label>
        <p className="mt-2 text-sm text-[#b9aea0]">
          Проверка каждые 3 минуты по YCLIENTS. Перед отправкой окно проверяется ещё раз; одно и то же окно гостю не приходит повторно; в тихие часы (по Владивостоку) уведомления не отправляются.
        </p>
        <p aria-live="polite" className="mt-3 min-h-[20px] text-sm font-semibold text-[#f0b45e]">{message}</p>
        <button type="submit" disabled={busy !== ''} className={`${primaryButton} mt-2`}>Сохранить</button>
      </form>

      <section className={cardClass}>
        <div className="flex items-center justify-between gap-3">
          <p className={eyebrowClass}>Свободные окна сейчас (все бани)</p>
          <button type="button" className={secondaryButton} onClick={() => void load()}>Обновить</button>
        </div>
        {data.windows === null ? <p className="mt-3 text-[#f0b45e]">YCLIENTS временно недоступен.</p> : data.windows.length === 0 ? <p className="mt-3 text-[#b9aea0]">Свободных окон нет.</p> : (
          <ul className="mt-3 grid gap-2">
            {data.windows.map((window) => (
              <li key={window.key} className="flex flex-wrap items-center justify-between gap-3 border-t border-[#d6a15f]/15 pt-2">
                <span className="font-bold">
                  {BATH_NAMES[window.bathId]} · {formatDayLabel(window.date, today)} · {window.start} – {formatWindowEnd(window, today)}
                  <span className="ml-2 font-semibold text-[#b9aea0]">{formatDuration(window.durationMinutes)}</span>
                </span>
                <button type="button" disabled={busy !== ''} className={secondaryButton} onClick={() => send(window)}>{busy === window.key ? 'Отправка…' : 'Отправить'}</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={cardClass}>
        <p className={eyebrowClass}>История: автоматические и ручные</p>
        <div className="mt-3"><HistoryTable history={data.history} /></div>
      </section>
    </div>
  );
}
