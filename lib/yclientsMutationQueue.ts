const operations = new Map<string, Promise<unknown>>();

export async function serializeYclientsMutation<T>(key: string, perform: () => Promise<T>): Promise<T> {
  const pending = operations.get(key) ?? Promise.resolve();
  const task = pending.catch(() => undefined).then(perform);
  operations.set(key, task);
  try { return await task; }
  finally { if (operations.get(key) === task) operations.delete(key); }
}
