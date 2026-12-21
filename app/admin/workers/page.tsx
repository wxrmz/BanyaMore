'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import AdminGate from '@/components/admin/AdminGate';
import type { WorkerPermissions } from '@/lib/adminRoles';

type Worker = {
  id: string;
  login: string;
  name: string;
  permissions: WorkerPermissions;
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
};

const inputClass = 'mt-2 block h-12 w-full rounded-lg border border-[#d6a15f]/35 bg-[#0f0c09] px-4 text-base font-semibold text-[#f4eee4] outline-none transition focus:border-[#d6a15f]';
const labelClass = 'text-sm font-bold uppercase tracking-[0.12em] text-[#b9aea0]';
const primaryButton = 'inline-flex min-h-[48px] items-center justify-center rounded-lg border border-[#d6a15f] bg-[#d6a15f] px-5 text-[13px] font-extrabold uppercase tracking-[0.12em] text-[#15110d] transition hover:-translate-y-0.5 disabled:pointer-events-none disabled:opacity-55';
const secondaryButton = 'inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#d6a15f]/50 px-4 text-[13px] font-extrabold uppercase tracking-[0.1em] text-[#f4eee4] transition hover:border-[#d6a15f] hover:bg-[#d6a15f]/10 disabled:pointer-events-none disabled:opacity-55';
const cardClass = 'rounded-lg border border-[#d6a15f]/35 bg-[#15110d] p-5 sm:p-6';

async function api(url: string, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
  });
  const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; workers?: Worker[] };
  if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось выполнить запрос.');
  return payload;
}

function PermissionChecks({ value, onChange }: { value: WorkerPermissions; onChange: (value: WorkerPermissions) => void }) {
  return (
    <div className="flex flex-wrap gap-4">
      {([['cleaning', 'Уборка'], ['kitchen', 'Кухня'], ['schedule', 'Просмотр бань на день']] as const).map(([key, label]) => (
        <label key={key} className="inline-flex min-h-[44px] cursor-pointer items-center gap-3 text-base font-bold text-[#f4eee4]">
          <input
            type="checkbox"
            checked={value[key] === true}
            onChange={(event) => onChange({ ...value, [key]: event.target.checked })}
            className="h-5 w-5 accent-[#d6a15f]"
          />
          {label}
        </label>
      ))}
    </div>
  );
}

function WorkerCard({ worker, onChanged, permissionsOnly }: { worker: Worker; onChanged: () => void; permissionsOnly: boolean }) {
  const [permissions, setPermissions] = useState(worker.permissions);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => setPermissions(worker.permissions), [worker.permissions]);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMessage('');
    try {
      await action();
      setMessage(done);
      onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Ошибка.');
    } finally {
      setBusy(false);
    }
  }

  const patch = (body: Record<string, unknown>) =>
    api(`/api/admin/workers/${worker.id}`, { method: 'PATCH', body: JSON.stringify(body) });
  const permissionsChanged = permissions.cleaning !== worker.permissions.cleaning || permissions.kitchen !== worker.permissions.kitchen
    || Boolean(permissions.schedule) !== Boolean(worker.permissions.schedule);

  return (
    <li className={`app-rise ${cardClass} transition-opacity duration-300 ${worker.disabled ? 'opacity-70' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-xl font-extrabold">{worker.name}</p>
          <p className="mt-1 break-all text-sm font-semibold text-[#b9aea0]">Логин: {worker.login}</p>
        </div>
        <span className={`rounded-full border px-3 py-1 text-xs font-extrabold uppercase tracking-[0.1em] ${worker.disabled ? 'border-[#b9aea0]/40 text-[#b9aea0]' : 'border-[#d6a15f]/50 text-[#d6a15f]'}`}>
          {worker.disabled ? 'Отключён' : 'Активен'}
        </span>
      </div>

      <div className="mt-4">
        <p className={labelClass}>Доступ</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <PermissionChecks value={permissions} onChange={setPermissions} />
          {permissionsChanged ? (
            <button type="button" disabled={busy} className={secondaryButton} onClick={() => run(() => patch({ permissions }), 'Доступ сохранён.')}>
              Сохранить доступ
            </button>
          ) : null}
        </div>
      </div>

      {!permissionsOnly && <>
      <form
        className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => patch({ password }).then(() => setPassword('')), 'Пароль изменён.');
        }}
      >
        <label className="block flex-1">
          <span className={labelClass}>Новый пароль</span>
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" className={inputClass} />
        </label>
        <button type="submit" disabled={busy || !password} className={secondaryButton}>Сбросить пароль</button>
      </form>

      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy}
          className={secondaryButton}
          onClick={() => run(() => patch({ disabled: !worker.disabled }), worker.disabled ? 'Включён.' : 'Отключён.')}
        >
          {worker.disabled ? 'Включить' : 'Отключить'}
        </button>
        <button
          type="button"
          disabled={busy}
          className={`${secondaryButton} border-[#e07a5f]/60 text-[#f0a08a] hover:border-[#e07a5f] hover:bg-[#e07a5f]/10`}
          onClick={() => {
            if (window.confirm(`Удалить работника «${worker.name}»? Это нельзя отменить.`)) {
              void run(() => api(`/api/admin/workers/${worker.id}`, { method: 'DELETE' }), 'Удалён.');
            }
          }}
        >
          Удалить
        </button>
      </div>
      </>}
      <p aria-live="polite" className="mt-3 min-h-[20px] text-sm font-semibold text-[#f0b45e]">{message}</p>
    </li>
  );
}

function WorkersManager({ permissionsOnly }: { permissionsOnly: boolean }) {
  const [workers, setWorkers] = useState<Worker[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [login, setLogin] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [permissions, setPermissions] = useState<WorkerPermissions>({ cleaning: true, kitchen: false });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const payload = await api('/api/admin/workers');
      setWorkers(payload.workers ?? []);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Не удалось загрузить.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api('/api/admin/workers', { method: 'POST', body: JSON.stringify({ login, name, password, permissions }) });
      setLogin('');
      setName('');
      setPassword('');
      setMessage('Работник добавлен.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Не удалось сохранить.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <h1 className="text-2xl font-extrabold sm:text-3xl">Работники</h1>
      {!permissionsOnly && <form onSubmit={handleCreate} className={cardClass}>
        <p className="text-[13px] font-extrabold uppercase tracking-[0.18em] text-[#d6a15f]">Новый работник</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className={labelClass}>Логин</span>
            <input value={login} onChange={(event) => setLogin(event.target.value)} autoComplete="off" autoCapitalize="none" className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Имя</span>
            <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" className={inputClass} />
          </label>
          <label className="block">
            <span className={labelClass}>Пароль</span>
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" className={inputClass} />
          </label>
        </div>
        <div className="mt-4">
          <p className={labelClass}>Доступ</p>
          <div className="mt-2"><PermissionChecks value={permissions} onChange={setPermissions} /></div>
        </div>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p aria-live="polite" className="min-h-[24px] text-sm font-semibold text-[#f0b45e]">{message}</p>
          <button type="submit" disabled={busy || !login || !name || !password} className={primaryButton}>
            {busy ? 'Сохранение...' : 'Добавить'}
          </button>
        </div>
      </form>}

      {loadError ? <p className="text-base font-semibold text-[#f0b45e]">{loadError}</p> : null}
      {workers === null && !loadError ? <p className="text-base font-bold text-[#b9aea0]">Загрузка…</p> : null}
      {workers?.length === 0 ? <p className="text-base font-bold text-[#b9aea0]">Работников пока нет.</p> : null}
      {workers?.length ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {workers.map((worker) => <WorkerCard key={worker.id} worker={worker} onChanged={load} permissionsOnly={permissionsOnly} />)}
        </ul>
      ) : null}
    </div>
  );
}

export default function AdminWorkersPage() {
  return <AdminGate roles={['owner', 'director', 'admin']}>{(identity) => <WorkersManager permissionsOnly={identity.role === 'admin'} />}</AdminGate>;
}
