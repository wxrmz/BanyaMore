'use client';

import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import AdminNav from '@/components/admin/AdminNav';
import { type AdminAccess, type AdminRole, type WorkerPermissions, getAdminRoleLabel } from '@/lib/adminRoles';

export type AdminGateIdentity = {
  role: AdminRole;
  login: string;
  access: AdminAccess;
  name?: string;
  permissions?: WorkerPermissions;
};

type SessionResponse = Partial<AdminGateIdentity> & { authenticated?: boolean };

const OWNER_LEVEL: AdminRole[] = ['owner', 'director'];

export default function AdminGate({
  roles,
  children,
}: {
  roles: AdminRole[];
  children: (identity: AdminGateIdentity) => ReactNode;
}) {
  const [identity, setIdentity] = useState<AdminGateIdentity | null>(null);
  const [status, setStatus] = useState<'checking' | 'ready' | 'denied'>('checking');

  useEffect(() => {
    let ignore = false;
    fetch('/api/admin/session', { cache: 'no-store' })
      .then((response) => response.json() as Promise<SessionResponse>)
      .then((payload) => {
        if (ignore) return;
        if (payload.authenticated && payload.role && payload.access) {
          setIdentity({
            role: payload.role,
            login: payload.login ?? '',
            access: payload.access,
            name: payload.name,
            permissions: payload.permissions,
          });
        }
        setStatus('ready');
      })
      .catch(() => { if (!ignore) setStatus('denied'); });
    return () => { ignore = true; };
  }, []);

  const allowed = identity !== null && (
    roles.includes(identity.role)
    || (OWNER_LEVEL.includes(identity.role) && roles.some((role) => OWNER_LEVEL.includes(role)))
  );

  async function handleLogout() {
    await fetch('/api/admin/logout', { method: 'POST' }).catch(() => undefined);
    window.location.assign('/admin/calendar-note');
  }

  return (
    <main className="admin-page min-h-screen bg-[#080706] px-4 py-8 text-[#f4eee4] sm:px-6 lg:px-10">
      {status === 'checking' ? (
        <p className="py-20 text-center text-base font-bold text-[#b9aea0]">Проверка доступа…</p>
      ) : !identity || !allowed ? (
        <div className="mx-auto mt-16 w-full max-w-xl rounded-lg border border-[#d6a15f]/35 bg-[#15110d] p-5 sm:p-7">
          <p className="text-[13px] font-extrabold uppercase tracking-[0.18em] text-[#d6a15f]">Баня-Море</p>
          <h1 className="mt-2 text-2xl font-extrabold">{identity ? 'Нет доступа к разделу' : 'Нужно войти'}</h1>
          <p className="mt-3 text-base text-[#b9aea0]">
            {identity ? 'Этот раздел недоступен для вашей учётной записи.' : 'Войдите в админ-панель, затем вернитесь на эту страницу.'}
          </p>
          <Link
            href={identity?.role === 'worker' ? '/worker' : '/admin/calendar-note'}
            className="mt-5 inline-flex min-h-[48px] items-center justify-center rounded-lg border border-[#d6a15f] bg-[#d6a15f] px-5 text-[13px] font-extrabold uppercase tracking-[0.12em] text-[#15110d]"
          >
            {identity?.role === 'worker' ? 'Мои задачи' : 'Ко входу'}
          </Link>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-[1500px]">
          <AdminNav />
          <div className="mb-6 flex items-center justify-end gap-3">
            <div className="flex min-h-[40px] items-center rounded-full border border-[#d6a15f]/35 bg-[#d6a15f]/10 px-4 text-sm font-extrabold uppercase tracking-[0.1em] text-[#d6a15f]">
              {getAdminRoleLabel(identity.role)}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-[44px] items-center justify-center rounded-lg border border-[#d6a15f]/50 px-4 text-base font-extrabold uppercase tracking-[0.08em] text-[#f4eee4] transition hover:border-[#d6a15f] hover:bg-[#d6a15f]/10"
            >
              Выйти
            </button>
          </div>
          {children(identity)}
        </div>
      )}
    </main>
  );
}
