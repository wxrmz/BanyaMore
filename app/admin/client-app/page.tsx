'use client';

import { useState } from 'react';
import AdminGate from '@/components/admin/AdminGate';
import AdminClientAnalytics from '@/components/admin/AdminClientAnalytics';
import AdminClientNotifications from '@/components/admin/AdminClientNotifications';
import AdminClientPosts from '@/components/admin/AdminClientPosts';
import AdminClientWindows from '@/components/admin/AdminClientWindows';

const TABS = [
  { id: 'posts', label: 'Публикации' },
  { id: 'notifications', label: 'Уведомления' },
  { id: 'windows', label: 'Свободные окна' },
  { id: 'analytics', label: 'Аналитика' },
] as const;

function ClientAppAdmin() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('posts');
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-extrabold sm:text-3xl">Клиентское веб-приложение</h1>
        <a href="/app" target="_blank" rel="noopener" className="text-sm font-bold text-[#d6a15f] underline-offset-4 hover:underline">Открыть /app</a>
      </div>
      <div role="tablist" aria-label="Разделы" className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`inline-flex min-h-[44px] shrink-0 items-center rounded-lg border px-4 text-sm font-extrabold uppercase tracking-[0.08em] transition ${
              tab === item.id ? 'border-[#d6a15f] bg-[#d6a15f]/15 text-[#f4eee4]' : 'border-[#d6a15f]/30 text-[#b9aea0] hover:border-[#d6a15f]/70'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        <div key={tab} className="app-rise">{tab === 'posts' ? <AdminClientPosts /> : tab === 'notifications' ? <AdminClientNotifications /> : tab === 'windows' ? <AdminClientWindows /> : <AdminClientAnalytics />}</div>
      </div>
    </div>
  );
}

export default function ClientAppAdminPage() {
  return <AdminGate roles={['owner', 'director']}>{() => <ClientAppAdmin />}</AdminGate>;
}
