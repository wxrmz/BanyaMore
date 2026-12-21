'use client';

import { useCallback, useEffect, useState } from 'react';
import WorkerHistory from './WorkerHistory';
import WorkerReminder from './WorkerReminder';
import type { CleaningTaskDto } from '@/lib/cleaning';
import { cleaningDate, cleaningInterval, cleaningLine, cleaningPhase, duration, isCleaningActive } from '@/lib/cleaningCountdown';

const REFRESH_MS = 20_000;
const TICK_MS = 15_000;
const MINUTE = 60_000;
const PROBLEM_MAX = 300;

const primaryButton = 'inline-flex min-h-[56px] flex-1 items-center justify-center rounded-lg border border-[#d6a15f] bg-[#d6a15f] px-5 text-base font-extrabold uppercase tracking-[0.08em] text-[#15110d] transition disabled:pointer-events-none disabled:opacity-55';
const secondaryButton = 'inline-flex min-h-[56px] flex-1 items-center justify-center rounded-lg border border-[#d6a15f]/50 px-5 text-base font-extrabold uppercase tracking-[0.08em] text-[#f4eee4] transition hover:border-[#d6a15f] hover:bg-[#d6a15f]/10 disabled:pointer-events-none disabled:opacity-55';
const cardClass = 'rounded-lg border bg-[#15110d] p-5';

const statusTone: Record<CleaningTaskDto['status'], string> = {
  waiting: 'border-[#d6a15f]/50 text-[#d6a15f]',
  in_progress: 'border-[#7fb3d5]/60 text-[#9fd0f0]',
  done: 'border-[#7fbf7f]/60 text-[#a6dca6]',
  problem: 'border-[#e07a5f]/70 text-[#f0a08a]',
};

function CleaningTime({ task, withDate = true }: { task: CleaningTaskDto; withDate?: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const line = cleaningLine(Date.parse(task.bookingEnd), task.requiredMinutes, task.started && task.status === 'problem' ? 'in_progress' : task.status, now, withDate);
  return <p className="mt-2 text-lg font-bold text-[#e2b475]">{line.charAt(0).toUpperCase() + line.slice(1)}</p>;
}

function TaskCard({ task, onChanged, canRemind }: { task: CleaningTaskDto; onChanged: () => void; canRemind: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problemOpen, setProblemOpen] = useState(false);
  const [problem, setProblem] = useState('');

  async function act(action: 'problem', text?: string) {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`/api/worker/cleaning/${encodeURIComponent(task.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, text }),
        cache: 'no-store',
      });
      const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось сохранить.');
      setProblemOpen(false);
      setProblem('');
      onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Ошибка.');
    } finally {
      setBusy(false);
    }
  }

  const alert = task.status !== 'done' && (task.overdue || task.urgent);
  return (
    <li id={`task-${task.id}`} className={`app-rise ${cardClass} transition-[border-color,opacity] duration-500 ${alert ? 'border-[#e07a5f]/70' : 'border-[#d6a15f]/35'} ${task.status === 'done' ? 'opacity-60' : ''}`}>
      <p className="text-base font-extrabold tracking-[0.08em] text-[#d6a15f]">{cleaningDate(Date.parse(task.bookingEnd))}</p>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-2xl font-extrabold">{task.bathTitle}</h3>
        <div className="flex flex-wrap gap-2">
          {task.urgent && task.status !== 'done' ? <span className="rounded-full border border-[#e07a5f]/70 px-3 py-1 text-xs font-extrabold uppercase tracking-[0.1em] text-[#f0a08a]">Срочно</span> : null}
          {task.overdue ? <span className="rounded-full border border-[#e07a5f]/70 px-3 py-1 text-xs font-extrabold uppercase tracking-[0.1em] text-[#f0a08a]">Просрочено</span> : null}
        </div>
      </div>
      <CleaningTime task={task} withDate={false} />
      {task.previousEndClock ? (
        <p className="mt-2 rounded-lg bg-[#d6a15f]/15 px-3 py-2 text-base font-bold text-[#f0b45e]">
          Время уборки изменилось: было {task.previousEndClock}
        </p>
      ) : null}
      <dl className="mt-3 grid gap-1 text-lg">
        <div><dt className="inline text-[#b9aea0]">Окончание бронирования: </dt><dd className="inline font-extrabold">{task.bookingEndClock}</dd></div>
        <div><dt className="inline text-[#b9aea0]">Следующее бронирование: </dt><dd className="inline font-extrabold">{task.nextStartClock ?? 'нет'}</dd></div>
        <div>
          <dt className="inline text-[#b9aea0]">Время на уборку: </dt>
          <dd className="inline font-extrabold">
            {task.availableLabel}
          </dd>
        </div>
        <div>
          <dt className="inline text-[#b9aea0]">Статус: </dt>
          <dd className="inline">
            <span className={`rounded-full border px-3 py-0.5 text-base font-extrabold ${statusTone[task.status]}`}>{task.statusLabel}</span>
          </dd>
        </div>
      </dl>
      {canRemind && task.problem ? <p className="mt-3 break-words rounded-lg border border-[#e07a5f]/50 px-3 py-2 text-base text-[#f0a08a]">Проблема: {task.problem}</p> : null}
      {canRemind && task.updatedBy ? <p className="mt-2 text-sm text-[#b9aea0]">Отметил(а): {task.updatedBy}</p> : null}

      {canRemind ? <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        {!problemOpen ? (
          <button type="button" disabled={busy} className={secondaryButton} onClick={() => setProblemOpen(true)}>Сообщить о проблеме</button>
        ) : null}
      </div> : null}
      {canRemind && problemOpen ? (
        <form
          className="mt-3 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void act('problem', problem.trim());
          }}
        >
          <label className="block">
            <span className="text-sm font-bold uppercase tracking-[0.12em] text-[#b9aea0]">Что случилось?</span>
            <textarea
              value={problem}
              maxLength={PROBLEM_MAX}
              rows={3}
              onChange={(event) => setProblem(event.target.value)}
              className="mt-2 block w-full rounded-lg border border-[#d6a15f]/35 bg-[#0f0c09] p-3 text-base text-[#f4eee4] outline-none focus:border-[#d6a15f]"
            />
          </label>
          <div className="flex gap-3">
            <button type="submit" disabled={busy || !problem.trim()} className={primaryButton}>Отправить</button>
            <button type="button" disabled={busy} className={secondaryButton} onClick={() => setProblemOpen(false)}>Отмена</button>
          </div>
        </form>
      ) : null}
      {canRemind && <WorkerReminder kind="cleaning" task={task.id} initial={`Уборка · ${task.bathTitle}`} />}
      <p aria-live="polite" className="mt-2 min-h-[20px] text-sm font-semibold text-[#f0b45e]">{message}</p>
    </li>
  );
}

const cleaningEnd = (task: CleaningTaskDto) => Date.parse(task.bookingEnd) + task.requiredMinutes * MINUTE;

function WorkerTaskCard({ task, now }: { task: CleaningTaskDto; now: number }) {
  const end = Date.parse(task.bookingEnd);
  const phase = cleaningPhase(end, task.requiredMinutes, now);
  const countdown = phase === 'upcoming'
    ? `До начала ${duration(Math.ceil((end - now) / MINUTE))}`
    : `С начала ${duration(Math.floor((now - end) / MINUTE))}`;
  const alert = task.overdue || task.urgent;
  return (
    <li id={`task-${task.id}`} className={`app-rise ${cardClass} ${alert ? 'border-[#e07a5f]/70' : 'border-[#d6a15f]/35'}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className="min-w-0 break-words text-2xl font-extrabold">{task.bathTitle}</h3>
        <span className={`shrink-0 rounded-full border px-3 py-1 text-sm font-extrabold ${statusTone[task.status]}`}>{task.statusLabel}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-3xl font-extrabold tabular-nums text-[#e2b475]">{cleaningInterval(end, task.requiredMinutes, now)}</p>
        <p className="text-lg font-bold tabular-nums">{countdown}</p>
      </div>
      {task.previousEndClock ? (
        <p className="mt-3 rounded-lg bg-[#d6a15f]/15 px-3 py-2 text-base font-bold text-[#f0b45e]">
          Время уборки изменилось: было {task.previousEndClock}
        </p>
      ) : null}
      <dl className="mt-4 grid grid-cols-2 border-t border-[#d6a15f]/35 pt-4">
        <div className="min-w-0 pr-3">
          <dt className="text-base text-[#b9aea0]">Бронь до</dt>
          <dd className="text-2xl font-extrabold tabular-nums">{task.bookingEndClock}</dd>
        </div>
        <div className="min-w-0 border-l border-[#d6a15f]/35 pl-3">
          <dt className="text-base text-[#b9aea0]">Следующая бронь</dt>
          <dd className="text-2xl font-extrabold tabular-nums">{task.nextStartClock ?? 'Нет'}</dd>
        </div>
      </dl>
      <p className="mt-3 text-base">Время на уборку: {task.availableLabel}</p>
    </li>
  );
}

function BathSummary({ tasks }: { tasks: CleaningTaskDto[] }) {
  const baths = Array.from(new Set(tasks.map((task) => task.bathTitle)));
  if (!baths.length) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {baths.map((bath) => {
        const own = tasks.filter((task) => task.bathTitle === bath);
        const current = own.find((task) => task.released && task.status !== 'done')
          ?? own.find((task) => !task.released)
          ?? own[own.length - 1];
        return (
          <li key={bath} className={`${cardClass} border-[#d6a15f]/35`}>
            <p className="text-lg font-extrabold">{bath}</p>
            <CleaningTime task={current} />
            <span className={`mt-2 inline-block rounded-full border px-3 py-0.5 text-sm font-extrabold ${statusTone[current.status]}`}>
              {current.overdue ? 'просрочено' : current.statusLabel}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export default function CleaningBoard({ summary = false, focusId, canRemind = summary }: { summary?: boolean; focusId?: string; canRemind?: boolean }) {
  const [tasks, setTasks] = useState<CleaningTaskDto[] | null>(null);
  const [error, setError] = useState('');
  const [failing, setFailing] = useState(false);
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/worker/cleaning', { cache: 'no-store' });
      const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; tasks?: CleaningTaskDto[]; failing?: boolean };
      if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось загрузить задачи.');
      setTasks(payload.tasks ?? []);
      setFailing(Boolean(payload.failing));
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Нет связи.');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (focusId && tasks) document.getElementById(`task-${focusId}`)?.scrollIntoView({ block: 'center' });
  }, [focusId, tasks]);

  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (canRemind) return;
    const tick = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(tick);
  }, [canRemind]);
  const nearest = Math.min(...(tasks ?? []).map(cleaningEnd).filter((end) => end > now));
  useEffect(() => {
    if (canRemind || !Number.isFinite(nearest)) return;
    const exact = window.setTimeout(() => setNow(Date.now()), nearest - Date.now() + 50);
    return () => window.clearTimeout(exact);
  }, [canRemind, nearest]);

  const problems = tasks?.filter((task) => task.status === 'problem') ?? [];
  const visible = canRemind ? tasks : tasks?.filter((task) => task.status !== 'done' && isCleaningActive(Date.parse(task.bookingEnd), task.requiredMinutes, now));
  return (
    <div className="grid gap-4">
      {error ? <p className="text-base font-semibold text-[#f0b45e]">{error}</p> : null}
      {failing ? <p className="text-base font-semibold text-[#f0b45e]">Нет связи с YCLIENTS — показаны последние известные данные.</p> : null}
      {tasks === null && !error ? <p className="text-lg font-bold text-[#b9aea0]">Загрузка…</p> : null}
      {visible?.length === 0 ? <p className="text-lg font-bold text-[#b9aea0]">{tasks?.length ? 'Все уборки завершены.' : 'На сегодня уборок нет.'}</p> : null}
      {summary && tasks ? <BathSummary tasks={tasks} /> : null}
      {summary && problems.length ? (
        <div className={`${cardClass} border-[#e07a5f]/70`}>
          <p className="text-[13px] font-extrabold uppercase tracking-[0.18em] text-[#f0a08a]">Сообщения о проблемах</p>
          <ul className="mt-2 grid gap-2">
            {problems.map((task) => (
              <li key={task.id} className="break-words text-base">
                <b>{task.bathTitle}, {task.bookingEndClock}:</b> {task.problem} {task.updatedBy ? <span className="text-[#b9aea0]">— {task.updatedBy}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {visible?.length ? (
        <ul className={`grid gap-4 ${canRemind ? 'lg:grid-cols-2' : ''}`}>
          {visible.map((task) => canRemind
            ? <TaskCard key={task.id} task={task} onChanged={() => { setVersion((value) => value + 1); void load(); }} canRemind />
            : <WorkerTaskCard key={task.id} task={task} now={now} />)}
        </ul>
      ) : null}
      <WorkerHistory kind="cleaning" update={version} focusId={focusId && !tasks?.some((task) => task.id === focusId) ? focusId : undefined} />
    </div>
  );
}
