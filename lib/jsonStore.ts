import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, open, unlink } from 'fs/promises';
import path from 'path';

const dataDir = () => path.join(process.cwd(), 'data');

const globalLocks = globalThis as typeof globalThis & { __banyaMoreJsonLocks?: Map<string, Promise<unknown>> };
const locks = globalLocks.__banyaMoreJsonLocks ?? new Map<string, Promise<unknown>>();
globalLocks.__banyaMoreJsonLocks = locks;

const fileFor = (name: string) => {
  if (!/^[a-z0-9][a-z0-9._-]*\.json$/i.test(name)) throw new Error(`Invalid data file name: ${name}`);
  return path.join(dataDir(), name);
};

export async function readJson<T>(name: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(fileFor(name), 'utf8')) as T;
  } catch {
    return structuredClone(fallback);
  }
}

async function readForUpdate<T>(name: string, fallback: T): Promise<{ value: T; original?: string }> {
  const file = fileFor(name);
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { value: structuredClone(fallback) };
    throw error;
  }
  try {
    return { value: JSON.parse(text) as T, original: text };
  } catch {
    const backup = `${file}.corrupt-${Date.now()}`;
    await rename(file, backup);
    console.error(`[jsonStore] ${name} was not valid JSON; moved to ${path.basename(backup)}`);
    return { value: structuredClone(fallback) };
  }
}

async function writeJsonAtomic(name: string, text: string) {
  const file = fileFor(name);
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${randomUUID()}.tmp`;
  const handle = await open(tmp, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(text, 'utf8');
    } finally {
      await handle.close();
    }
    await rename(tmp, file);
  } catch (error) {
    await unlink(tmp).catch(() => undefined);
    throw error;
  }
}

export function updateJson<T, R = void>(
  name: string,
  fallback: T,
  mutate: (value: T) => R | Promise<R>,
): Promise<R> {
  const previous = locks.get(name) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    const { value, original } = await readForUpdate(name, fallback);
    const result = await mutate(value);
    const text = `${JSON.stringify(value)}\n`;
    if (text !== original) await writeJsonAtomic(name, text);
    return result;
  });
  locks.set(name, next);
  void next.finally(() => { if (locks.get(name) === next) locks.delete(name); }).catch(() => undefined);
  return next;
}
