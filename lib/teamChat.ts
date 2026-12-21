import { createHash, randomUUID } from 'node:crypto';
import type { StaffMember } from './adminAccounts.ts';
import type { AdminRole } from './adminRoles.ts';
import { readJson, updateJson } from './jsonStore.ts';

const FILE = 'team-chat.json';
const MAX_MESSAGES = 2000;
const MAX_TEXT = 1000;
const MAX_LIMIT = 500;

export type ChatMessage = { id: string; authorKey: string; name: string; role: AdminRole; text: string; at: number };

export class ChatInputError extends Error {}

export const cleanChatText = (value: unknown): string =>
  typeof value === 'string'
    ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim()
    : '';

export async function addChatMessage(author: StaffMember, text: string, now = Date.now()): Promise<ChatMessage> {
  const clean = cleanChatText(text);
  if (!clean) throw new ChatInputError('Введите сообщение.');
  if (clean.length > MAX_TEXT) throw new ChatInputError(`Сообщение длиннее ${MAX_TEXT} символов.`);
  const message: ChatMessage = { id: randomUUID(), authorKey: author.key, name: author.name, role: author.role, text: clean, at: now };
  await updateJson<ChatMessage[]>(FILE, [], (list) => {
    const kept = (Array.isArray(list) ? list : []).concat(message).slice(-MAX_MESSAGES);
    list.splice(0, list.length, ...kept);
  });
  return message;
}

export async function listChatMessages(afterId?: string, limit = 200): Promise<ChatMessage[]> {
  const stored = await readJson<ChatMessage[]>(FILE, []);
  const list = Array.isArray(stored) ? stored : [];
  const take = Math.min(Math.max(1, Math.floor(limit) || 1), MAX_LIMIT);
  const index = afterId ? list.findIndex((message) => message.id === afterId) : -1;
  return index >= 0 ? list.slice(index + 1).slice(0, take) : list.slice(-take);
}

export const chatForViewer = (messages: ChatMessage[], viewer: { role: AdminRole }): ChatMessage[] =>
  viewer.role !== 'worker' ? messages : messages.map((message) => message.authorKey.startsWith('admin:')
    ? { ...message, authorKey: `a-${createHash('sha256').update(message.authorKey).digest('hex').slice(0, 12)}` } : message);

export const chatRoleBadge = (role: AdminRole): 'Админ' | 'Владелец' | 'Директор' | null =>
  role === 'admin' ? 'Админ' : role === 'owner' ? 'Владелец' : role === 'director' ? 'Директор' : null;

export const chatRecipients = (staff: StaffMember[], authorKey: string): Array<{ key: string; url: string }> =>
  staff
    .filter((member) => member.key !== authorKey)
    .map((member) => ({ key: member.key, url: member.role === 'worker' ? '/worker?tab=chat' : '/admin/team-chat' }));

export const findStaff = (staff: StaffMember[], session: { login: string; role: AdminRole; workerId?: string }): StaffMember | null => {
  const key = session.role === 'worker' ? session.workerId : `admin:${session.login}`;
  return (key && staff.find((member) => member.key === key)) || null;
};
