'use client';

import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from 'react';
import type { AdminRole } from '@/lib/adminRoles';
import type { TeamTask } from '@/lib/teamTasks';
import { fromName } from '@/lib/russianName';
import { VLADIVOSTOK_TIME_ZONE } from '@/lib/vladivostokTime';
import { BellBanner, Heading } from '@/components/team/TeamChat';

type TasksDto = {
  me: string;
  role: AdminRole;
  active: TeamTask[];
  history: TeamTask[];
  personal?: { active: TeamTask[]; history: TeamTask[] };
  admins?: Array<{ login: string; name: string }>;
  workers?: Array<{ id: string; name: string }>;
};

const POLL_MS = 20_000;
const MAX_SEEN = 300;

const field = 'min-h-[52px] w-full min-w-0 rounded-xl font-normal border border-[#d6a15f]/45 bg-[#15110d] px-4 text-lg text-[#f4eee4] outline-none focus:border-[#d6a15f]';
const primary = 'inline-flex min-h-[52px] w-full items-center justify-center rounded-xl border border-[#d6a15f] bg-[#d6a15f] px-4 text-lg font-extrabold text-[#15110d] transition-transform duration-150 ease-out active:scale-[0.97] disabled:opacity-50';
const secondary = 'inline-flex min-h-[48px] w-full min-w-0 items-center justify-center rounded-xl border border-[#d6a15f]/50 bg-[#15110d] px-3 text-center text-base font-bold leading-tight text-[#f4eee4] transition-transform duration-150 ease-out active:scale-[0.97] disabled:opacity-50';
const segment = (active: boolean) =>
  `inline-flex min-h-[52px] min-w-0 items-center justify-center rounded-xl border px-3 text-lg font-extrabold transition-transform duration-150 ease-out active:scale-[0.97] ${
    active ? 'border-[#d6a15f] bg-[#d6a15f] text-[#15110d]' : 'border-[#d6a15f]/40 bg-[#15110d] text-[#f4eee4]'}`;

const dateTime = (at: number | null) => (at ? new Intl.DateTimeFormat('ru-RU', {
  timeZone: VLADIVOSTOK_TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
}).format(at) : '');

const seenToken = (task: TeamTask, role: AdminRole) => (role === 'worker' ? `${task.id}:${task.assignedAt ?? 0}` : task.id);

async function post(body: Record<string, unknown>): Promise<TeamTask> {
  const response = await fetch('/api/team/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; task?: TeamTask };
  if (!response.ok || !data.ok || !data.task) throw new Error(data.message || 'Не удалось сохранить.');
  return data.task;
}

function Badge({ problem }: { problem: boolean }) {
  return <span className={`shrink-0 rounded-lg border px-3 py-1 text-base font-bold ${problem ? 'border-[#f0b45e] bg-[#f0b45e]/15 text-[#f6bb71]' : 'border-[#d6a15f] text-[#d6a15f]'}`}>
    {problem ? 'Есть проблема' : 'Назначена'}
  </span>;
}

function Problem({ task, label = 'Есть проблема' }: { task: TeamTask; label?: string }) {
  if (!task.problem) return null;
  return <div className="rounded-lg border border-[#f0b45e]/60 bg-[#f0b45e]/10 px-4 py-3">
    <p className="text-base font-extrabold text-[#f6bb71]">{label}</p>
    {task.problem.reason && <p className="mt-1 whitespace-pre-wrap break-words text-base [overflow-wrap:anywhere]">{task.problem.reason}</p>}
  </div>;
}

function Card({ task, highlight, children, aside }: { task: TeamTask; highlight: boolean; children?: ReactNode; aside?: ReactNode }) {
  return <li id={`team-task-${task.id}`} className={`grid min-w-0 scroll-mt-24 gap-3 rounded-xl border border-[#d6a15f]/35 bg-[#15110d] p-5 transition-shadow duration-300 sm:p-6 ${
    highlight ? 'shadow-[0_0_0_3px_#f6bb71]' : ''}`}>
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2">
      <h3 className="min-w-[11ch] flex-1 break-words text-2xl font-extrabold leading-tight [overflow-wrap:anywhere]">{task.title}</h3>
      {aside}
    </div>
    {children}
  </li>;
}

const vladivostokNow = () => new Date(Date.now() + 10 * 3_600_000).toISOString().slice(0, 16);

function Reminders({ task, busy, run }: { task: TeamTask; busy: boolean; run: (body: Record<string, unknown>, after?: () => void) => Promise<void> }) {
  const [at, setAt] = useState('');
  const pending = (task.reminders ?? []).filter((item) => !item.sentAt);
  const inputId = `reminder-${task.id}`;
  return <div className="grid min-w-0 gap-2">
    <label htmlFor={inputId} className="text-lg font-bold">Напоминания</label>
    {pending.length > 0 && <ul className="grid gap-2">
      {pending.map((item) => <li key={item.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-[#d6a15f]/25 px-3 py-2">
        <span className="text-lg tabular-nums">{dateTime(item.at)}</span>
        <button type="button" className="min-h-[44px] rounded-lg border border-[#d6a15f]/40 px-3 text-base font-bold" disabled={busy}
          onClick={() => void run({ action: 'removeReminder', reminderId: item.id })}>Убрать</button>
      </li>)}
    </ul>}
    <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
      <input id={inputId} type="datetime-local" className={field} value={at} min={vladivostokNow()} onChange={(event) => setAt(event.target.value)} />
      <button type="button" className={`${secondary} sm:w-auto sm:px-5`} disabled={busy || !at} onClick={() => void run({ action: 'addReminder', at }, () => setAt(''))}>Добавить</button>
    </div>
    <p className="text-sm text-[#b9aea0]">Время по Владивостоку. После отметки «Выполнена» напоминания отменяются.</p>
  </div>;
}

function useTaskAction(task: TeamTask, onChanged: (task: TeamTask) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const run = useCallback(async (body: Record<string, unknown>, after?: () => void) => {
    setBusy(true);
    setNote('');
    try {
      onChanged(await post({ ...body, id: task.id }));
      setError('');
      after?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Нет связи.');
    } finally {
      setBusy(false);
    }
  }, [task.id, onChanged]);
  return { busy, error, note, setNote, run };
}

function PersonalCard({ task, highlight, onChanged }: { task: TeamTask; highlight: boolean; onChanged: (task: TeamTask) => void }) {
  const { busy, error, run } = useTaskAction(task, onChanged);
  return <Card task={task} highlight={highlight}>
    {task.description && <p className="whitespace-pre-wrap break-words text-lg leading-snug [overflow-wrap:anywhere]">{task.description}</p>}
    <Reminders task={task} busy={busy} run={run} />
    <hr className="border-[#d6a15f]/25" />
    <button type="button" className={secondary} disabled={busy} onClick={() => void run({ action: 'complete' })}>Отметить выполненной</button>
    {error && <p role="alert" className="text-base font-semibold text-[#f0b45e]">{error}</p>}
  </Card>;
}

function AdminCard({ task, workers, highlight, onChanged }: {
  task: TeamTask; workers: Array<{ id: string; name: string }>; highlight: boolean; onChanged: (task: TeamTask) => void;
}) {
  const [workerId, setWorkerId] = useState(task.assignee ?? '');
  const [problemOpen, setProblemOpen] = useState(false);
  const [reason, setReason] = useState(task.problem?.reason ?? '');
  const { busy, error, note, setNote, run } = useTaskAction(task, onChanged);

  const selectId = `assignee-${task.id}`;
  return <Card task={task} highlight={highlight}>
    <p className="text-lg text-[#b9aea0]">От {fromName(task.createdBy.name)}</p>
    {task.description && <p className="whitespace-pre-wrap break-words text-lg leading-snug [overflow-wrap:anywhere]">{task.description}</p>}
    <Problem task={task} />
    <div className="grid min-w-0 items-center gap-2 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-4">
      <label htmlFor={selectId} className="text-lg">Исполнитель</label>
      <select id={selectId} className={field} value={workerId} onChange={(event) => setWorkerId(event.target.value)}>
        <option value="">Выберите работника</option>
        {workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
        {task.assignee && !workers.some((worker) => worker.id === task.assignee) && <option value={task.assignee}>{task.assigneeName}</option>}
      </select>
    </div>
    <button type="button" className={primary} disabled={busy || !workerId || workerId === task.assignee}
      onClick={() => void run({ action: 'assign', workerId })}>
      {task.assignee && workerId === task.assignee ? `Назначено: ${task.assigneeName}` : 'Назначить'}
    </button>
    {task.assignee && <>
      <Reminders task={task} busy={busy} run={run} />
      <button type="button" className={secondary} disabled={busy}
        onClick={() => void run({ action: 'nudge' }, () => setNote(`Напоминание отправлено: ${task.assigneeName}.`))}>Напомнить сейчас</button>
      {note && <p role="status" className="text-base font-semibold text-[#d6a15f]">{note}</p>}
    </>}
    <hr className="border-[#d6a15f]/25" />
    <div className="grid grid-cols-2 gap-3 max-[399px]:grid-cols-1">
      <button type="button" className={secondary} disabled={busy} onClick={() => void run({ action: 'complete' })}>Отметить выполненной</button>
      <button type="button" className={secondary} disabled={busy} aria-expanded={problemOpen} onClick={() => setProblemOpen((open) => !open)}>Есть проблема</button>
    </div>
    {problemOpen && <div className="grid gap-2">
      <label htmlFor={`reason-${task.id}`} className="text-base font-bold">Причина</label>
      <textarea id={`reason-${task.id}`} rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)}
        className={`${field} py-3`} placeholder="Что мешает выполнить задачу" />
      <button type="button" className={primary} disabled={busy} onClick={() => void run({ action: 'problem', reason }, () => setProblemOpen(false))}>Сохранить проблему</button>
    </div>}
    {error && <p role="alert" className="text-base font-semibold text-[#f0b45e]">{error}</p>}
  </Card>;
}

function HistoryCard({ task, highlight, worker }: { task: TeamTask; highlight: boolean; worker: boolean }) {
  return <Card task={task} highlight={highlight}>
    {task.kind !== 'personal' && <p className="text-lg text-[#b9aea0]">{worker ? `Назначил(а) ${task.assignedBy ?? '—'} · Админ` : `От ${fromName(task.createdBy.name)}`}</p>}
    {task.description && <p className="whitespace-pre-wrap break-words text-lg leading-snug [overflow-wrap:anywhere]">{task.description}</p>}
    <dl className="grid gap-1 text-base">
      {!worker && task.kind !== 'personal' && <div className="flex flex-wrap gap-x-2"><dt className="text-[#b9aea0]">Исполнитель:</dt><dd className="break-words">{task.assigneeName ?? 'не назначен'}</dd></div>}
      <div className="flex flex-wrap gap-x-2"><dt className="text-[#b9aea0]">Выполнена:</dt><dd className="tabular-nums">{dateTime(task.doneAt)}</dd></div>
    </dl>
    <Problem task={task} />
  </Card>;
}

function NewTaskForm({ admins }: { admins: Array<{ login: string; name: string }> }) {
  const [toAdmin, setToAdmin] = useState(admins[0]?.login ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const task = await post({ action: 'create', toAdmin, title, description });
      const name = admins.find((admin) => admin.login === task.toAdmin)?.name ?? task.toAdmin;
      setResult({ ok: true, text: `Задача «${task.title}» отправлена: ${name}.` });
      setTitle('');
      setDescription('');
    } catch (cause) {
      setResult({ ok: false, text: cause instanceof Error ? cause.message : 'Нет связи.' });
    } finally {
      setBusy(false);
    }
  }

  if (!admins.length) return <p className="text-lg font-bold text-[#b9aea0]">Нет учётных записей администраторов — задачу некому отправить.</p>;
  return <form className="grid min-w-0 gap-5" onSubmit={submit}>
    <label className="grid gap-2 text-lg font-bold">Кому
      <select className={field} value={toAdmin} onChange={(event) => setToAdmin(event.target.value)} required>
        {admins.map((admin) => <option key={admin.login} value={admin.login}>{admin.name} · Админ</option>)}
      </select>
    </label>
    <label className="grid gap-2 text-lg font-bold">Название
      <input className={field} value={title} maxLength={120} required onChange={(event) => setTitle(event.target.value)} />
    </label>
    <label className="grid gap-2 text-lg font-bold">Описание
      <textarea className={`${field} min-h-[140px] py-3 font-normal`} value={description} maxLength={2000} rows={4} onChange={(event) => setDescription(event.target.value)} />
    </label>
    <button type="submit" className={primary} disabled={busy || !title.trim() || !toAdmin}>{busy ? 'Отправка…' : 'Отправить задачу'}</button>
    {result && <p role={result.ok ? 'status' : 'alert'} className={`break-words text-base font-semibold ${result.ok ? 'text-[#d6a15f]' : 'text-[#f0b45e]'}`}>{result.text}</p>}
  </form>;
}

function AdminNewTask({ personal, workers, onCreated }: {
  personal: boolean; workers: Array<{ id: string; name: string }>; onCreated: (task: TeamTask) => void;
}) {
  const [open, setOpen] = useState(false);
  const [workerId, setWorkerId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      onCreated(await post(personal ? { action: 'create', personal: true, title, description } : { action: 'create', workerId, title, description }));
      setTitle('');
      setDescription('');
      setError('');
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Нет связи.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) return <button type="button" className={primary} onClick={() => setOpen(true)}>{personal ? 'Новая задача себе' : 'Новая задача работнику'}</button>;
  return <form className="grid min-w-0 gap-4 rounded-xl border border-[#d6a15f]/35 bg-[#15110d] p-5" onSubmit={submit}>
    {!personal && <label className="grid gap-2 text-lg font-bold">Исполнитель
      <select className={field} value={workerId} required onChange={(event) => setWorkerId(event.target.value)}>
        <option value="">Выберите работника</option>
        {workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
      </select>
    </label>}
    <label className="grid gap-2 text-lg font-bold">Название
      <input className={field} value={title} maxLength={120} required onChange={(event) => setTitle(event.target.value)} />
    </label>
    <label className="grid gap-2 text-lg font-bold">Описание
      <textarea className={`${field} min-h-[120px] py-3`} value={description} maxLength={2000} rows={3} onChange={(event) => setDescription(event.target.value)} />
    </label>
    <div className="grid grid-cols-2 gap-3 max-[399px]:grid-cols-1">
      <button type="submit" className={primary} disabled={busy || !title.trim() || (!personal && !workerId)}>{busy ? 'Сохранение…' : 'Создать'}</button>
      <button type="button" className={secondary} disabled={busy} onClick={() => setOpen(false)}>Отмена</button>
    </div>
    {!personal && <p className="text-sm text-[#b9aea0]">Работник сразу получит уведомление. Напоминания можно добавить в карточке задачи.</p>}
    {error && <p role="alert" className="text-base font-semibold text-[#f0b45e]">{error}</p>}
  </form>;
}

export default function TeamTasks({ headingAs = 'h2' }: { headingAs?: 'h1' | 'h2' }) {
  const [data, setData] = useState<TasksDto | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'active' | 'history'>('active');
  const [scope, setScope] = useState<'team' | 'personal'>('team');
  const [highlight, setHighlight] = useState('');
  const [seen, setSeen] = useState<string[] | null>(null);
  const [focus, setFocus] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch('/api/team/tasks', { cache: 'no-store', signal });
      const payload = (await response.json().catch(() => ({}))) as Partial<TasksDto> & { ok?: boolean; message?: string };
      if (!response.ok || !payload.ok || !payload.role || !Array.isArray(payload.active) || !Array.isArray(payload.history)) {
        throw new Error(payload.message || 'Задачи недоступны.');
      }
      setData(payload as TasksDto);
      setError('');
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : 'Нет связи.');
    }
  }, []);

  useEffect(() => {
    setFocus(new URLSearchParams(window.location.search).get('task'));
    const controller = new AbortController();
    void load(controller.signal);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(controller.signal); }, POLL_MS);
    return () => { controller.abort(); clearInterval(timer); };
  }, [load]);

  const storageKey = data ? `team-tasks-seen:${data.me}` : '';
  useEffect(() => {
    if (!storageKey) return;
    try { setSeen(JSON.parse(localStorage.getItem(storageKey) ?? '[]') as string[]); } catch { setSeen([]); }
  }, [storageKey]);

  const markSeen = useCallback((task: TeamTask) => {
    if (!data) return;
    const token = seenToken(task, data.role);
    setSeen((current) => {
      if (current?.includes(token)) return current;
      const next = [...(current ?? []), token].slice(-MAX_SEEN);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [data, storageKey]);

  const open = useCallback((task: TeamTask) => {
    setScope(task.kind === 'personal' ? 'personal' : 'team');
    setView(task.status === 'done' ? 'history' : 'active');
    setHighlight(task.id);
    markSeen(task);
    requestAnimationFrame(() => requestAnimationFrame(() =>
      document.getElementById(`team-task-${task.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })));
  }, [markSeen]);

  useEffect(() => {
    if (!focus || !data || seen === null) return;
    const task = [...data.active, ...data.history, ...(data.personal?.active ?? []), ...(data.personal?.history ?? [])].find((item) => item.id === focus);
    setFocus(null);
    if (task) open(task);
  }, [focus, data, seen, open]);

  const replace = useCallback((task: TeamTask) => {
    setData((current) => {
      if (!current) return current;
      const rest = (list: TeamTask[]) => list.filter((item) => item.id !== task.id);
      const place = (lists: { active: TeamTask[]; history: TeamTask[] }) => (task.status === 'done'
        ? { active: rest(lists.active), history: [task, ...rest(lists.history)] }
        : { active: lists.active.some((item) => item.id === task.id) ? lists.active.map((item) => (item.id === task.id ? task : item)) : [task, ...lists.active], history: lists.history });
      if (task.kind === 'personal') return { ...current, personal: place(current.personal ?? { active: [], history: [] }) };
      return { ...current, ...place(current) };
    });
  }, []);

  const role = data?.role;
  const ownerLevel = role === 'owner' || role === 'director';
  const isWorker = role === 'worker';
  const fresh = data && seen && !ownerLevel ? data.active.find((task) => (isWorker || task.createdBy.role !== 'admin') && !seen.includes(seenToken(task, data.role))) : undefined;
  const isAdmin = role === 'admin';
  const lists = data ? (isAdmin && scope === 'personal' ? data.personal ?? { active: [], history: [] } : data) : null;
  const list = lists ? (view === 'active' ? lists.active : lists.history) : [];

  return <section className="grid min-w-0 gap-5" aria-label="Задачи">
    <Heading as={headingAs}>{ownerLevel ? 'Новая задача' : 'Задачи'}</Heading>
    {error && <p role="alert" className="text-base font-semibold text-[#f0b45e]">{error}</p>}
    {!data && !error && <p role="status" className="text-lg font-bold text-[#b9aea0]">Загрузка…</p>}
    {data && ownerLevel && <NewTaskForm admins={data.admins ?? []} />}
    {data && !ownerLevel && <>
      {isAdmin && <div className="grid grid-cols-2 gap-2" role="group" aria-label="Чьи задачи">
        <button type="button" aria-pressed={scope === 'team'} className={segment(scope === 'team')} onClick={() => setScope('team')}>Команда</button>
        <button type="button" aria-pressed={scope === 'personal'} className={segment(scope === 'personal')} onClick={() => setScope('personal')}>Мои задачи</button>
      </div>}
      {isAdmin && <AdminNewTask key={scope} personal={scope === 'personal'} workers={data.workers ?? []} onCreated={(task) => { replace(task); setView('active'); }} />}
      {fresh && <BellBanner title={isWorker ? 'Вам назначена задача' : `Новая задача от ${fresh.createdBy.role === 'director' ? 'директора' : 'владельца'}`} detail={fresh.title} arrow={isWorker} onOpen={() => open(fresh)} />}
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Список задач">
        <button type="button" aria-pressed={view === 'active'} className={segment(view === 'active')} onClick={() => setView('active')}>
          {isWorker ? 'Мои задачи' : 'Активные'}
        </button>
        <button type="button" aria-pressed={view === 'history'} className={segment(view === 'history')} onClick={() => setView('history')}>История</button>
      </div>
      {list.length === 0 && <p className="text-lg font-bold text-[#b9aea0]">{view === 'active' ? 'Активных задач нет.' : 'Выполненных задач пока нет.'}</p>}
      <ul className="grid min-w-0 gap-4">
        {list.map((task) => view === 'history'
          ? <HistoryCard key={task.id} task={task} highlight={highlight === task.id} worker={isWorker} />
          : isWorker
            ? <Card key={task.id} task={task} highlight={highlight === task.id} aside={<Badge problem={Boolean(task.problem)} />}>
              <p className="text-lg text-[#b9aea0]">Назначил(а) {task.assignedBy ?? '—'} · Админ</p>
              {task.description && <p className="whitespace-pre-wrap break-words text-lg leading-snug [overflow-wrap:anywhere]">{task.description}</p>}
              <Problem task={task} label="Причина" />
            </Card>
            : task.kind === 'personal'
              ? <PersonalCard key={task.id} task={task} highlight={highlight === task.id} onChanged={replace} />
              : <AdminCard key={task.id} task={task} workers={data.workers ?? []} highlight={highlight === task.id} onChanged={replace} />)}
      </ul>
    </>}
  </section>;
}
