import { createHash, randomUUID } from 'node:crypto';
import { readJson, updateJson } from './jsonStore.ts';
import { JournalError } from './yclientsJournal.ts';
import { str } from './yclientsJournalActions.ts';

export type MessageTemplate = { id: string; title: string; text: string };
const fileFor = (login: string) => `message-templates-${createHash('sha256').update(login).digest('hex')}.json`;
type Store = { items: MessageTemplate[] };
export const messageTemplates = (login: string) => readJson<Store>(fileFor(login), { items: [] });

export async function saveMessageTemplate(login: string, body: Record<string, unknown>) {
  const title = str(body.title, 100);
  const text = str(body.text, 5000);
  if (!title || !text) throw new JournalError('Укажите название и текст шаблона.');
  return updateJson<Store, MessageTemplate>(fileFor(login), { items: [] }, (store) => {
    const id = str(body.id, 36);
    const index = store.items.findIndex((item) => item.id === id);
    if (id && index < 0) throw new JournalError('Шаблон не найден.', 404);
    const template = { id: id || randomUUID(), title, text };
    if (index < 0) {
      if (store.items.length >= 100) throw new JournalError('Достигнут лимит шаблонов.');
      store.items.push(template);
    } else store.items[index] = template;
    return template;
  });
}
