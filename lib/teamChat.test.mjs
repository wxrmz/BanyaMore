import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const originalCwd = process.cwd();
const tempDir = mkdtempSync(path.join(tmpdir(), 'banya-chat-'));
process.chdir(tempDir);

const { addChatMessage, listChatMessages, chatRoleBadge, chatRecipients, chatForViewer } = await import('./teamChat.ts');

test.after(() => {
  process.chdir(originalCwd);
  rmSync(tempDir, { recursive: true, force: true });
});

const ivan = { key: 'w-ivan', login: 'ivan', role: 'worker', name: 'Иван' };
const maria = { key: 'admin:maria', login: 'maria', role: 'admin', name: 'Мария' };
const oleg = { key: 'admin:oleg', login: 'oleg', role: 'owner', name: 'Олег' };

test('addChatMessage: empty and 1001 chars rejected; control chars removed, newlines kept', async () => {
  await assert.rejects(addChatMessage(ivan, '   '));
  await assert.rejects(addChatMessage(ivan, 'я'.repeat(1001)));
  const ok = await addChatMessage(ivan, 'я'.repeat(1000));
  assert.equal(ok.text.length, 1000);
  const message = await addChatMessage(maria, '  Привет\u0007\r\nвторая\tстрока  ', 123);
  assert.deepEqual(
    { authorKey: message.authorKey, name: message.name, role: message.role, text: message.text, at: message.at },
    { authorKey: 'admin:maria', name: 'Мария', role: 'admin', text: 'Привет\nвтораястрока', at: 123 },
  );
  const after = await listChatMessages(ok.id);
  assert.deepEqual(after.map((item) => item.id), [message.id]);
});

test('the 2001st message pushes out the first', async () => {
  rmSync(path.join(tempDir, 'data'), { recursive: true, force: true });
  const first = await addChatMessage(ivan, 'first');
  for (let i = 0; i < 1999; i++) await addChatMessage(ivan, `m${i}`);
  assert.equal((await listChatMessages(undefined, 5000)).length, 500);
  const all = JSON.parse(readFileSync(path.join(tempDir, 'data', 'team-chat.json'), 'utf8'));
  assert.equal(all.length, 2000);
  assert.equal(all[0].id, first.id);
  await addChatMessage(ivan, 'last');
  const next = JSON.parse(readFileSync(path.join(tempDir, 'data', 'team-chat.json'), 'utf8'));
  assert.equal(next.length, 2000);
  assert.notEqual(next[0].id, first.id);
  assert.equal(next.at(-1).text, 'last');
  assert.equal((await listChatMessages(first.id, 3)).at(-1).text, 'last');
});

test('chatRoleBadge', () => {
  assert.equal(chatRoleBadge('admin'), 'Админ');
  assert.equal(chatRoleBadge('owner'), 'Владелец');
  assert.equal(chatRoleBadge('director'), 'Директор');
  assert.equal(chatRoleBadge('worker'), null);
  assert.equal(chatRoleBadge('copy'), null);
});

test('chatRecipients: everyone but the author, worker vs admin URL', () => {
  assert.deepEqual(chatRecipients([ivan, maria, oleg], 'admin:maria'), [
    { key: 'w-ivan', url: '/worker?tab=chat' },
    { key: 'admin:oleg', url: '/admin/team-chat' },
  ]);
});

test('chatForViewer: workers get opaque stable ids instead of admin:<login>, admins see keys as stored', () => {
  const messages = [{ id: '1', authorKey: 'admin:maria', name: 'Мария', role: 'admin', text: 'a', at: 1 },
    { id: '2', authorKey: 'admin:maria', name: 'Мария', role: 'admin', text: 'b', at: 2 },
    { id: '3', authorKey: 'w-ivan', name: 'Иван', role: 'worker', text: 'c', at: 3 }];
  const forWorker = chatForViewer(messages, ivan);
  assert.equal(JSON.stringify(forWorker).includes('admin:'), false);
  assert.equal(JSON.stringify(forWorker).includes('maria'), false);
  assert.match(forWorker[0].authorKey, /^a-[0-9a-f]{12}$/);
  assert.equal(forWorker[0].authorKey, forWorker[1].authorKey);
  assert.equal(forWorker[2].authorKey, 'w-ivan');
  assert.deepEqual(chatForViewer(messages, oleg), messages);
});
