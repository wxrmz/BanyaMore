'use client';

import { useState } from 'react';
import AdminGate from '@/components/admin/AdminGate';
import AdminClientNotifications from '@/components/admin/AdminClientNotifications';

const TABS = [
  { id: 'app', label: 'Приложение' },
  { id: 'notifications', label: 'Уведомления' },
] as const;

function ClientPreview() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('app');
  return (
    <div className="grid w-full gap-6">
      <div role="tablist" aria-label="Разделы" className="flex gap-2">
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
        {tab === 'app'
          ? <iframe src="/app" title="Клиентское приложение" className="block min-h-[80dvh] w-full rounded-lg border border-[#d6a15f]/30 bg-[#080706]" />
          : <div className="mx-auto w-full max-w-6xl"><AdminClientNotifications /></div>}
      </div>
    </div>
  );
}

export default function ClientPreviewPage() {
  return <AdminGate roles={['admin']}>{() => <ClientPreview />}</AdminGate>;
}
