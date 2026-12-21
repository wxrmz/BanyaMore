import { removeWorkerSubscriptions } from './workerSubscriptions.ts';
import { createHash, randomBytes, randomUUID, scrypt, scryptSync, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

const scryptAsync = promisify(scrypt) as (password: string, salt: string, keylen: number) => Promise<Buffer>;
import { readFileSync } from 'fs';
import path from 'path';
import { adminAccountLogins } from './adminAccounts.ts';
import type { WorkerPermissions } from './adminRoles.ts';
import { updateJson } from './jsonStore.ts';

export type Worker = {
  id: string;
  login: string;
  name: string;
  passwordHash: string;
  permissions: WorkerPermissions;
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PublicWorker = Omit<Worker, 'passwordHash'>;

type WorkersFile = { workers: Worker[] };

export class WorkerInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkerInputError';
  }
}

const FILE = 'workers.json';
const EMPTY: WorkersFile = { workers: [] };
const MAX_WORKERS = 200;
const MAX_PASSWORD_LENGTH = 200;
const LOGIN_PATTERN = /^[a-zA-Z0-9._-]{3,40}$/;
const SCRYPT_KEYLEN = 64;

export const minWorkerPasswordLength = () => (process.env.NODE_ENV === 'production' ? 12 : 8);

export const hashPassword = (password: string) => {
  const salt = randomBytes(16).toString('base64url');
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN).toString('base64url');
  return `scrypt$${salt}$${hash}`;
};

export const verifyPassword = async (password: string, stored: string) => {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = await scryptAsync(password, salt, expected.length || SCRYPT_KEYLEN);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

const DUMMY_HASH = hashPassword(randomUUID());

export const passwordFingerprint = (passwordHash: string) =>
  createHash('sha256').update(passwordHash).digest('base64url').slice(0, 16);

const state = globalThis as typeof globalThis & { __banyaMoreWorkers?: Worker[] };

const loadSync = (): Worker[] => {
  if (!state.__banyaMoreWorkers) {
    try {
      const parsed = JSON.parse(readFileSync(path.join(process.cwd(), 'data', FILE), 'utf8')) as Partial<WorkersFile>;
      state.__banyaMoreWorkers = Array.isArray(parsed.workers) ? parsed.workers : [];
    } catch {
      state.__banyaMoreWorkers = [];
    }
  }
  return state.__banyaMoreWorkers;
};

const write = async <R>(mutate: (file: WorkersFile) => R) => {
  try {
    return await updateJson<WorkersFile, R>(FILE, EMPTY, (file) => {
      if (!Array.isArray(file.workers)) file.workers = [];
      return mutate(file);
    });
  } finally {
    state.__banyaMoreWorkers = undefined;
  }
};

const toPublic = ({ passwordHash: _hash, ...worker }: Worker): PublicWorker => ({
  ...worker,
  permissions: { ...worker.permissions },
});

const cleanName = (value: unknown) => {
  if (typeof value !== 'string') throw new WorkerInputError('Укажите имя.');
  const name = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 60) throw new WorkerInputError('Имя: от 1 до 60 символов.');
  return name;
};

const cleanPassword = (value: unknown) => {
  const min = minWorkerPasswordLength();
  if (typeof value !== 'string' || value.length < min || value.length > MAX_PASSWORD_LENGTH) {
    throw new WorkerInputError(`Пароль: от ${min} до ${MAX_PASSWORD_LENGTH} символов.`);
  }
  return value;
};

const cleanPermissions = (value: unknown): WorkerPermissions => {
  if (!value || typeof value !== 'object') throw new WorkerInputError('Укажите доступ.');
  const { cleaning, kitchen, schedule } = value as Record<string, unknown>;
  if (typeof cleaning !== 'boolean' || typeof kitchen !== 'boolean' || (schedule !== undefined && typeof schedule !== 'boolean')) throw new WorkerInputError('Укажите доступ.');
  return { cleaning, kitchen, ...(schedule !== undefined ? { schedule } : {}) };
};

export async function listWorkers(): Promise<PublicWorker[]> {
  return loadSync().map(toPublic);
}

export const getWorkerSync = (id: string): Worker | null =>
  loadSync().find((worker) => worker.id === id) ?? null;

export async function createWorker(input: {
  login: string;
  name: string;
  password: string;
  permissions: WorkerPermissions;
}): Promise<PublicWorker> {
  const login = typeof input.login === 'string' ? input.login.trim() : '';
  if (!LOGIN_PATTERN.test(login)) {
    throw new WorkerInputError('Логин: 3–40 символов, латиница, цифры, точка, дефис, подчёркивание.');
  }
  const name = cleanName(input.name);
  const passwordHash = hashPassword(cleanPassword(input.password));
  const permissions = cleanPermissions(input.permissions);
  const lower = login.toLowerCase();
  if (adminAccountLogins().some((existing) => existing.toLowerCase() === lower)) {
    throw new WorkerInputError('Такой логин уже занят.');
  }

  return write((file) => {
    if (file.workers.some((worker) => worker.login.toLowerCase() === lower)) {
      throw new WorkerInputError('Такой логин уже занят.');
    }
    if (file.workers.length >= MAX_WORKERS) throw new WorkerInputError('Слишком много работников.');
    const now = new Date().toISOString();
    const worker: Worker = {
      id: randomUUID(),
      login,
      name,
      passwordHash,
      permissions,
      disabled: false,
      createdAt: now,
      updatedAt: now,
    };
    file.workers.push(worker);
    return toPublic(worker);
  });
}

export async function updateWorker(
  id: string,
  patch: { name?: string; password?: string; permissions?: WorkerPermissions; disabled?: boolean },
): Promise<PublicWorker | null> {
  const name = patch.name === undefined ? undefined : cleanName(patch.name);
  const passwordHash = patch.password === undefined ? undefined : hashPassword(cleanPassword(patch.password));
  const permissions = patch.permissions === undefined ? undefined : cleanPermissions(patch.permissions);
  if (patch.disabled !== undefined && typeof patch.disabled !== 'boolean') throw new WorkerInputError('Некорректный статус.');

  const updated = await write((file) => {
    const worker = file.workers.find((candidate) => candidate.id === id);
    if (!worker) return null;
    if (name !== undefined) worker.name = name;
    if (passwordHash !== undefined) worker.passwordHash = passwordHash;
    if (permissions !== undefined) worker.permissions = permissions;
    if (patch.disabled !== undefined) worker.disabled = patch.disabled;
    worker.updatedAt = new Date().toISOString();
    return toPublic(worker);
  });
  if (updated && (patch.disabled === true || passwordHash !== undefined)) await removeWorkerSubscriptions(id);
  return updated;
}

export async function deleteWorker(id: string): Promise<boolean> {
  const deleted = await write((file) => {
    const before = file.workers.length;
    file.workers = file.workers.filter((worker) => worker.id !== id);
    return file.workers.length !== before;
  });
  if (deleted) await removeWorkerSubscriptions(id);
  return deleted;
}

export const verifyWorkerCredentials = async (login: string, password: string): Promise<PublicWorker | null> => {
  if (typeof login !== 'string' || typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) return null;
  const worker = loadSync().find((candidate) => candidate.login === login.trim());
  const ok = await verifyPassword(password, worker?.passwordHash ?? DUMMY_HASH);
  return worker && ok && !worker.disabled ? toPublic(worker) : null;
};
