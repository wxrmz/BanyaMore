import type { AdminRole } from './adminRoles.ts';

const MIN_PRODUCTION_SESSION_SECRET_LENGTH = 32;
const MIN_PRODUCTION_PASSWORD_LENGTH = 12;

const MAX_NAME_LENGTH = 60;

type AdminAccount = { login: string; role: AdminRole; password: string; name?: string };

const cleanAccountName = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const name = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH).trim();
  return name || undefined;
};

const isAdminRole = (value: unknown): value is AdminRole =>
  value === 'admin' || value === 'owner' || value === 'director' || value === 'copy';

const additionalAccounts = (): AdminAccount[] => {
  const raw = process.env.ADMIN_USERS_JSON?.trim();
  if (!raw) return [];

  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) throw new Error('ADMIN_USERS_JSON must be an array.');

  return parsed.map((value) => {
    if (!value || typeof value !== 'object') throw new Error('Invalid admin account.');
    const account = value as { login?: unknown; password?: unknown; role?: unknown; name?: unknown };
    if (
      typeof account.login !== 'string'
      || typeof account.password !== 'string'
      || !account.login.trim()
      || !account.password
      || !isAdminRole(account.role)
    ) {
      throw new Error('Invalid admin account.');
    }
    return { login: account.login.trim(), password: account.password, role: account.role, name: cleanAccountName(account.name) };
  });
};

export const requireAdminConfig = () => {
  const configured = [
    {
      role: 'admin' as const,
      login: process.env.ADMIN_ADMIN_LOGIN?.trim() ?? '',
      password: process.env.ADMIN_ADMIN_PASSWORD ?? '',
      name: cleanAccountName(process.env.ADMIN_ADMIN_NAME),
    },
    {
      role: 'owner' as const,
      login: process.env.ADMIN_OWNER_LOGIN?.trim() ?? '',
      password: process.env.ADMIN_OWNER_PASSWORD ?? '',
      name: cleanAccountName(process.env.ADMIN_OWNER_NAME),
    },
    {
      role: 'director' as const,
      login: process.env.ADMIN_DIRECTOR_LOGIN?.trim() ?? '',
      password: process.env.ADMIN_DIRECTOR_PASSWORD ?? '',
      name: cleanAccountName(process.env.ADMIN_DIRECTOR_NAME),
    },
    {
      role: 'copy' as const,
      login: process.env.ADMIN_COPY_LOGIN?.trim() ?? '',
      password: process.env.ADMIN_COPY_PASSWORD ?? '',
      name: cleanAccountName(process.env.ADMIN_COPY_NAME),
    },
  ];
  const partiallyConfigured = configured.some((account) => Boolean(account.login) !== Boolean(account.password));
  const accounts: AdminAccount[] = [
    ...configured.filter((account) => account.login && account.password),
    ...additionalAccounts(),
  ];
  const sessionSecret = process.env.ADMIN_SESSION_SECRET ?? '';

  if (
    !sessionSecret ||
    (process.env.NODE_ENV === 'production' && sessionSecret.length < MIN_PRODUCTION_SESSION_SECRET_LENGTH) ||
    partiallyConfigured ||
    !accounts.length ||
    (process.env.NODE_ENV === 'production' && accounts.some((account) => account.password.length < MIN_PRODUCTION_PASSWORD_LENGTH)) ||
    new Set(accounts.map((account) => account.login)).size !== accounts.length
  ) {
    throw new Error('Admin authentication is not configured.');
  }

  return { accounts, sessionSecret };
};

export const adminAccountLogins = (): string[] => {
  try {
    return requireAdminConfig().accounts.map((account) => account.login);
  } catch {
    return [];
  }
};

export const adminAccountsPublic = (): Array<{ login: string; role: AdminRole; name: string }> => {
  try {
    return requireAdminConfig().accounts.map((account) => ({
      login: account.login,
      role: account.role,
      name: account.name ?? account.login,
    }));
  } catch {
    return [];
  }
};

export type StaffMember = { key: string; login: string; role: AdminRole; name: string };

export const staffNameOf = (session: { login: string; role: AdminRole; name?: string }): string => {
  if (session.role === 'worker') return cleanAccountName(session.name) ?? session.login;
  return adminAccountsPublic().find((account) => account.login === session.login)?.name ?? session.login;
};
