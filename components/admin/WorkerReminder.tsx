'use client';

import { useEffect, useState } from 'react';
import { buttonClass, primaryButtonClass } from '@/components/finance/FinanceShell';
import type { PublicWorker } from '@/lib/workers';

export default function WorkerReminder({ kind = 'all', task, initial = '' }: { kind?: 'all' | 'cleaning' | 'kitchen'; task?: string; initial?: string }) {
  const [open, setOpen] = useState(false);
  const [workers, setWorkers] = useState<PublicWorker[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState(initial);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch('/api/admin/workers', { cache: 'no-store', signal: controller.signal }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Не удалось получить список сотрудников.');
      if (!controller.signal.aborted) setWorkers((result.workers as PublicWorker[]).filter((worker) =>
        !worker.disabled && (kind === 'all' || worker.permissions[kind])));
    }).catch((cause: Error) => { if (!controller.signal.aborted) setStatus(cause.message); });
    return () => controller.abort();
  }, [open, kind]);

  return <div className="mt-3">
    <button type="button" className={buttonClass} onClick={() => setOpen((value) => !value)} aria-expanded={open}>
      {kind === 'all' ? 'Уведомить сотрудников' : 'Напомнить'}
    </button>
    {open && <form className="mt-2 grid gap-2" onSubmit={async (event) => {
      event.preventDefault();
      if (pending) return;
      setPending(true);
      setStatus('');
      const requestId = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, '0')).join('').padEnd(36, '0');
      try {
        const response = await fetch('/api/admin/worker-reminders', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind, task, recipients: selected, text, requestId }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Не удалось отправить push.');
        setStatus(data.sent ? `Принято push-сервисом · ${data.sent}. Ошибок · ${data.failed}.`
          : `Ни одно устройство не приняло уведомление. Ошибок · ${data.failed}.`);
      } catch (cause) { setStatus(cause instanceof Error ? cause.message : 'Не удалось отправить уведомление.'); }
      finally { setPending(false); }
    }}>
      <fieldset className="grid gap-1"><legend>Получатели</legend>
        {workers.map((worker) => <label className="flex items-center gap-2" key={worker.id}><input type="checkbox" checked={selected.includes(worker.id)}
          onChange={(e) => setSelected((value) => e.target.checked ? [...value, worker.id] : value.filter((id) => id !== worker.id))} />{worker.name}</label>)}
      </fieldset>
      <label className="grid gap-1">Текст уведомления<textarea maxLength={300} className="rounded bg-[#0f0c09] p-2 text-base" value={text} onChange={(e) => setText(e.target.value)} required /></label>
      <button className={primaryButtonClass} disabled={pending || !selected.length || !text.trim()}>Отправить</button>
      {status && <p role="status">{status}</p>}
    </form>}
  </div>;
}
