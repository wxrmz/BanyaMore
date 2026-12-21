'use client';

import { useEffect, useState } from 'react';
import type { FinanceOperation } from '@/lib/finance/engine';
import { buttonClass, formatMoney, type Period } from '@/components/finance/FinanceShell';
import { readApiJson } from '@/lib/readApiJson';

export type DrawerTarget = { cell: string; payment: 'all' | 'cash' | 'cashless'; title: string };

const paymentTitle = { all: 'все способы оплаты', cash: 'наличные', cashless: 'безналичные' };

export default function FinanceOperationsDrawer({ period, target, onClose }: { period: Period; target: DrawerTarget; onClose: () => void }) {
  const [state, setState] = useState<{ loading: boolean; error: string; operations: FinanceOperation[]; total: number; sum: number }>({ loading: true, error: '', operations: [], total: 0, sum: 0 });

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ ...period, cell: target.cell, payment: target.payment });
    setState({ loading: true, error: '', operations: [], total: 0, sum: 0 });
    fetch(`/api/admin/finance/operations?${query}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const payload = await readApiJson<{ ok: boolean; message?: string; operations?: FinanceOperation[]; total?: number; sum?: number }>(response);
        if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось загрузить операции.');
        setState({ loading: false, error: '', operations: payload.operations ?? [], total: payload.total ?? 0, sum: payload.sum ?? 0 });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ loading: false, error: error instanceof Error ? error.message : 'Ошибка загрузки.', operations: [], total: 0, sum: 0 });
      });
    return () => controller.abort();
  }, [period, target]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onClick={onClose} role="presentation">
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Операции: ${target.title}`}
        onClick={(event) => event.stopPropagation()}
        className="flex h-full w-full max-w-5xl flex-col border-l border-[#d6a15f]/30 bg-[#0f0c09] shadow-[0_0_80px_rgba(0,0,0,0.6)]"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#d6a15f]/20 px-4 py-4 sm:px-6">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-[#d6a15f]">Операции · {paymentTitle[target.payment]}</p>
            <h2 className="mt-1 text-xl font-extrabold text-[#f4eee4]">{target.title}</h2>
            {!state.loading && !state.error && (
              <p className="mt-1 text-sm font-semibold text-[#b9aea0]">
                {state.total} шт. · итог ячейки по операциям {formatMoney(state.sum)} ₽ (в таблице ниже доходы со знаком «+», расходы «−»)
                {state.total > state.operations.length && ` · показаны первые ${state.operations.length}`}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className={buttonClass} aria-label="Закрыть">✕</button>
        </header>
        <div className="flex-1 overflow-auto px-2 pb-6 sm:px-4">
          {state.loading && <p className="p-4 text-base font-semibold text-[#81776d]">Загрузка…</p>}
          {state.error && <p className="p-4 text-base font-semibold text-[#f0b45e]">{state.error}</p>}
          {!state.loading && !state.error && !state.operations.length && <p className="p-4 text-base font-semibold text-[#81776d]">Операций нет.</p>}
          {state.operations.length > 0 && (
            <table className="w-full min-w-[1100px] border-collapse text-sm">
              <thead className="sticky top-0 bg-[#201912] text-left text-xs font-extrabold uppercase tracking-[0.08em] text-[#d6a15f]">
                <tr>
                  {['Дата и время', 'Операция', 'Статья YCLIENTS', 'Сумма, ₽', 'Оплата', 'Касса', 'Комментарий', 'Источник', 'ID'].map((title) => (
                    <th key={title} className={`px-3 py-2 ${title.startsWith('Сумма') ? 'text-right' : ''}`}>{title}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.operations.map((op) => (
                  <tr key={op.id} className="border-t border-[#d6a15f]/10 align-top">
                    <td className="whitespace-nowrap px-3 py-2 text-[#b9aea0]">{op.vladDateTime}</td>
                    <td className="px-3 py-2 font-semibold text-[#f4eee4]">{op.name}</td>
                    <td className="px-3 py-2 text-[#b9aea0]">{op.articleTitle}{op.articleId && <span className="text-[#81776d]"> · {op.articleId}</span>}</td>
                    <td className={`whitespace-nowrap px-3 py-2 text-right font-extrabold ${op.amount < 0 ? 'text-[#f0a07a]' : 'text-[#9fd49a]'}`}>{formatMoney(op.amount)}</td>
                    <td className="px-3 py-2 text-[#b9aea0]">{op.payment === 'cash' ? 'Наличные' : 'Безналичные'}</td>
                    <td className="px-3 py-2 text-[#b9aea0]">{op.accountTitle}</td>
                    <td className="max-w-[260px] break-words px-3 py-2 text-[#b9aea0]">{op.comment}</td>
                    <td className="px-3 py-2 text-[#b9aea0]">{op.source}</td>
                    <td className="px-3 py-2 font-mono text-xs text-[#81776d]">{op.id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </aside>
    </div>
  );
}
