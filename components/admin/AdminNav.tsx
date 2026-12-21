'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { AdminRole } from '@/lib/adminRoles';

const LINKS: Array<{ href: string; label: string; roles: AdminRole[] }> = [
  { href: '/admin/calendar-note', label: 'Отчёты', roles: ['admin', 'owner', 'director', 'copy'] },
  { href: '/admin/yclients', label: 'YCLIENTS', roles: ['admin', 'owner', 'director'] },
  { href: '/admin/operation-history', label: 'История операций', roles: ['owner', 'director'] },
  { href: '/admin/finance', label: 'Финансовый отчёт', roles: ['owner', 'director'] },
  { href: '/admin/finance/mapping', label: 'Сопоставление статей', roles: ['owner', 'director'] },
  { href: '/admin/client-app', label: 'Клиентское приложение', roles: ['owner', 'director'] },
  { href: '/admin/workers', label: 'Работники', roles: ['owner', 'director', 'admin'] },
  { href: '/admin/cleaning', label: 'Уборка', roles: ['owner', 'director', 'admin'] },
  { href: '/admin/kitchen', label: 'Кухня', roles: ['owner', 'director', 'admin'] },
  { href: '/admin/client-preview', label: 'Клиентское приложение', roles: ['admin'] },
  { href: '/admin/tasks', label: 'Задачи', roles: ['admin', 'owner', 'director'] },
  { href: '/admin/team-chat', label: 'Чат команды', roles: ['admin', 'owner', 'director'] },
];

export default function AdminNav() {
  const pathname = usePathname();
  const [role, setRole] = useState<AdminRole | null>(null);

  useEffect(() => {
    let ignore = false;
    fetch('/api/admin/session', { cache: 'no-store' })
      .then((response) => response.json() as Promise<{ authenticated?: boolean; role?: AdminRole }>)
      .then((payload) => { if (!ignore && payload.authenticated && payload.role) setRole(payload.role); })
      .catch(() => undefined);
    return () => { ignore = true; };
  }, []);

  const links = role ? LINKS.filter((link) => link.roles.includes(role)) : [];
  if (links.length < 2) return null;

  const active = links
    .filter((link) => pathname === link.href || pathname?.startsWith(`${link.href}/`))
    .sort((left, right) => right.href.length - left.href.length)[0]?.href;

  return (
    <nav aria-label="Разделы админ-панели" className="-mx-4 mb-6 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex w-max gap-2 sm:w-auto sm:flex-wrap">
        {links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              aria-current={active === link.href ? 'page' : undefined}
              className={`inline-flex min-h-[44px] items-center whitespace-nowrap rounded-full border px-4 text-sm font-extrabold uppercase tracking-[0.08em] transition ${
                active === link.href
                  ? 'border-[#d6a15f] bg-[#d6a15f] text-[#15110d]'
                  : 'border-[#d6a15f]/35 bg-[#15110d] text-[#f4eee4] hover:border-[#d6a15f] hover:bg-[#d6a15f]/10'
              }`}
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
