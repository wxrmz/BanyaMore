'use client';

import { useEffect, useState } from 'react';
import { getExistingSubscription, isIosNeedsInstall, isPushSupported, subscribePush } from '@/lib/pushClient';
const cardClass = 'rounded-lg border border-[#d6a15f]/35 bg-[#15110d] p-5';

async function sendSubscription(subscription: unknown) {
  const response = await fetch('/api/worker/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription }),
  });
  if (!response.ok) throw new Error('Не удалось сохранить подписку.');
}

type PushState = 'checking' | 'unsupported' | 'ios-install' | 'denied' | 'enabled' | 'off';

export default function StaffPushSettings() {
  const [state, setState] = useState<PushState>('checking');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    (async () => {
      if (isIosNeedsInstall()) return 'ios-install' as const;
      if (!isPushSupported()) return 'unsupported' as const;
      if (Notification.permission === 'denied') return 'denied' as const;
      const existing = Notification.permission === 'granted' ? await getExistingSubscription() : null;
      if (existing) await sendSubscription(existing);
      return existing ? 'enabled' as const : 'off' as const;
    })()
      .then((next) => { if (!ignore) setState(next); })
      .catch(() => { if (!ignore) setState('off'); });
    return () => { ignore = true; };
  }, []);

  async function enable() {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/worker/push', { cache: 'no-store' });
      const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; publicKey?: string; message?: string };
      if (!response.ok || !payload.publicKey) throw new Error(payload.message || 'Уведомления временно недоступны.');
      await sendSubscription(await subscribePush(payload.publicKey));
      setState('enabled');
      setMessage('Уведомления включены.');
    } catch (error) {
      if (typeof Notification !== 'undefined' && Notification.permission === 'denied') setState('denied');
      setMessage(error instanceof Error ? error.message : 'Не удалось включить уведомления.');
    } finally {
      setBusy(false);
    }
  }

  if (state === 'checking') return null;
  return (
    <section className={`${cardClass} ${state === 'enabled' ? '' : 'border-[#d6a15f]'}`}>
      <p className="text-[13px] font-extrabold uppercase tracking-[0.18em] text-[#d6a15f]">Уведомления</p>
      {state === 'enabled' ? (
        <p className="mt-2 text-lg font-bold text-[#a6dca6]">Включены на этом устройстве.</p>
      ) : state === 'ios-install' ? (
        <div className="mt-2 grid gap-2 text-base text-[#f4eee4]">
          <p className="text-lg font-bold">На iPhone уведомления работают только с экрана «Домой».</p>
          <ol className="list-decimal pl-5 text-[#b9aea0]">
            <li>Откройте эту страницу в Safari.</li>
            <li>Нажмите «Поделиться» → «На экран „Домой“».</li>
            <li>Откройте приложение с иконки и нажмите «Включить уведомления».</li>
          </ol>
        </div>
      ) : state === 'unsupported' ? (
        <p className="mt-2 text-base text-[#b9aea0]">Этот браузер не поддерживает уведомления. Откройте страницу в Chrome или Safari.</p>
      ) : state === 'denied' ? (
        <p className="mt-2 text-base text-[#f0a08a]">Уведомления запрещены. Разрешите их в настройках браузера для этого сайта и обновите страницу.</p>
      ) : (
        <>
          <p className="mt-2 text-base text-[#b9aea0]">Чтобы узнавать о задачах сразу, даже при закрытой странице.</p>
          <button
            type="button"
            disabled={busy}
            onClick={enable}
            className="mt-3 inline-flex min-h-[56px] w-full items-center justify-center rounded-lg border border-[#d6a15f] bg-[#d6a15f] px-5 text-base font-extrabold uppercase tracking-[0.08em] text-[#15110d] disabled:opacity-55"
          >
            {busy ? 'Подключение…' : 'Включить уведомления'}
          </button>
        </>
      )}
      {state !== 'ios-install' && <details className="mt-2 text-sm text-[#b9aea0]">
        <summary>Как установить приложение</summary>
        <p>Android · меню браузера → «Установить приложение» или «Добавить на главный экран».</p>
        <p>iPhone · Safari → «Поделиться» → «На экран „Домой“».</p>
      </details>}
      <p aria-live="polite" className="mt-2 min-h-[20px] text-sm font-semibold text-[#f0b45e]">{message}</p>
    </section>
  );
}

