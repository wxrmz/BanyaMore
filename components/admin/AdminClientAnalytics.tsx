'use client';

import { useEffect, useState } from 'react';
import { adminApi, cardClass, CATEGORY_NAMES, eyebrowClass } from '@/components/admin/adminClientShared';

type Analytics = {
  users: number;
  disabled: number;
  active: number;
  byCategory: Record<string, number>;
  notifications: number;
  bySource: { auto: number; manual: number; scheduled: number };
  delivered: number;
  failed: number;
  clicks: number;
  uniqueClicks: number;
};

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className={cardClass}>
      <p className="text-sm font-bold uppercase tracking-[0.1em] text-[#b9aea0]">{label}</p>
      <p className="mt-2 text-3xl font-extrabold tabular-nums text-[#f4eee4]">{value}</p>
      {hint ? <p className="mt-1 text-sm text-[#b9aea0]">{hint}</p> : null}
    </div>
  );
}

export default function AdminClientAnalytics() {
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    adminApi<Analytics>('/api/admin/client-app/analytics').then(setData).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить.'));
  }, []);
  if (!data) return <p className="text-[#b9aea0]">{error || 'Загрузка…'}</p>;

  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Пользователи приложения" value={data.users} hint={`подключали уведомления; из них отключены браузером: ${data.disabled}`} />
        <Stat label="Активные подписчики" value={data.active} />
        <Stat label="Отправлено уведомлений" value={data.notifications} hint={`авто ${data.bySource.auto} · вручную ${data.bySource.manual} · по расписанию ${data.bySource.scheduled}`} />
        <Stat label="Доставлено" value={data.delivered} hint="принято push-сервисом браузера" />
        <Stat label="Ошибки доставки" value={data.failed} />
        <Stat label="Переходы из уведомлений" value={data.clicks} hint={`уникальных гостей: ${data.uniqueClicks}`} />
      </div>
      <section className={cardClass}>
        <p className={eyebrowClass}>Подписчики по категориям</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-4">
          {Object.entries(data.byCategory).map(([category, count]) => (
            <li key={category} className="flex justify-between gap-3 border-t border-[#d6a15f]/15 pt-2 font-bold sm:block sm:border-0 sm:pt-0">
              <span className="text-[#b9aea0]">{CATEGORY_NAMES[category] ?? category}</span>
              <span className="tabular-nums sm:mt-1 sm:block sm:text-2xl">{count}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className={cardClass}>
        <p className={eyebrowClass}>Бронирования после уведомлений</p>
        <p className="mt-2 text-base text-[#b9aea0]">
          Недоступно: нельзя достоверно определить. Подписка анонимна и не связана с клиентом YCLIENTS, а запись в YCLIENTS не знает, с какого уведомления пришёл гость.
        </p>
      </section>
      <p className="text-sm text-[#8f8577]">Только реальные счётчики из журнала отправок (последние 5000 записей общего журнала) и данных подписок.</p>
    </div>
  );
}
