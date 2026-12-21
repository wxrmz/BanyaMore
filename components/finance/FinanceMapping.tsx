'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { buttonClass, FinancePeriodPicker, formatMoney, inputClass, primaryButtonClass, useFinancePeriod } from '@/components/finance/FinanceShell';
import type { CommentRule, FinancePayment } from '@/lib/finance/defaultMapping';
import type { AccountStat, ArticleStat, FinanceOperation, FinanceReportBlock, ItemStat } from '@/lib/finance/engine';
import type { FinanceBlockId, FinanceRowDef } from '@/lib/finance/structure';
import { readApiJson } from '@/lib/readApiJson';

type MappingPayload = {
  ok: boolean;
  message?: string;
  blocks: Array<{ id: FinanceBlockId; title: string }>;
  rows: FinanceRowDef[];
  articles: ArticleStat[];
  items: ItemStat[];
  accounts: AccountStat[];
  unmapped: FinanceReportBlock;
  unmappedOperations: FinanceOperation[];
  updatedAt: string | null;
};

const SOLD = '@sold_items';
const TRANSFER = '@transfer';
const STATUS: Record<ArticleStat['status'], { title: string; className: string }> = {
  confirmed: { title: 'Подтверждено Owner', className: 'border-[#9fd49a]/50 text-[#9fd49a]' },
  auto: { title: 'Авто', className: 'border-[#d6a15f]/50 text-[#d6a15f]' },
  ambiguous: { title: 'Неоднозначно', className: 'border-[#f0a07a]/60 text-[#f0a07a]' },
  unmapped: { title: 'Не сопоставлено', className: 'border-[#f08a8a]/60 text-[#f08a8a]' },
};
const cell = 'px-3 py-2 align-top';
const headCell = 'px-3 py-2 text-left';
const sectionTitle = 'mb-3 mt-8 text-xl font-extrabold text-[#f4eee4]';

function RowSelect({ rows, blocks, value, onChange, special = false, label }: {
  rows: FinanceRowDef[];
  blocks: MappingPayload['blocks'];
  value: string;
  onChange: (value: string) => void;
  special?: boolean;
  label: string;
}) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass} w-full min-w-[220px] text-sm`}>
      <option value="">— не сопоставлено —</option>
      {special && <option value={SOLD}>Выручка по проданной услуге/товару</option>}
      {special && <option value={TRANSFER}>Перевод между кассами (исключить)</option>}
      {blocks.map((block) => (
        <optgroup key={block.id} label={block.title}>
          {rows.filter((row) => row.block === block.id).map((row) => <option key={row.key} value={row.key}>{row.title}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

function ArticleEditor({ article, data, onSave, onReset, onCancel }: {
  article: ArticleStat;
  data: MappingPayload;
  onSave: (value: { row: string; commentRules: CommentRule[]; payment: FinancePayment | null; basis: string }) => void;
  onReset: () => void;
  onCancel: () => void;
}) {
  const [row, setRow] = useState(article.row ?? '');
  const [rules, setRules] = useState<CommentRule[]>(article.commentRules);
  const [payment, setPayment] = useState<FinancePayment | ''>(article.payment ?? '');
  const [basis, setBasis] = useState(article.source === 'owner' ? article.basis : '');
  return (
    <div className="grid gap-3 rounded-lg border border-[#d6a15f]/30 bg-[#0f0c09] p-3">
      <RowSelect label="Строка отчёта" rows={data.rows} blocks={data.blocks} value={row} onChange={setRow} special />
      <div className="grid gap-2">
        <span className="text-xs font-bold uppercase tracking-[0.08em] text-[#81776d]">Правила по комментарию (первое совпадение)</span>
        {rules.map((rule, index) => (
          <div key={index} className="flex flex-wrap gap-2">
            <input
              aria-label="Комментарий содержит"
              value={rule.contains}
              maxLength={200}
              placeholder="комментарий содержит…"
              onChange={(event) => setRules(rules.map((item, position) => position === index ? { ...item, contains: event.target.value } : item))}
              className={`${inputClass} min-w-[160px] flex-1 text-sm`}
            />
            <div className="min-w-[220px] flex-1">
              <RowSelect label="Строка для правила" rows={data.rows} blocks={data.blocks} value={rule.row} onChange={(value) => setRules(rules.map((item, position) => position === index ? { ...item, row: value } : item))} />
            </div>
            <button type="button" className={buttonClass} onClick={() => setRules(rules.filter((_, position) => position !== index))} aria-label="Удалить правило">✕</button>
          </div>
        ))}
        <button type="button" className={`${buttonClass} justify-self-start`} onClick={() => setRules([...rules, { contains: '', row: '' }])} disabled={rules.length >= 20}>+ правило</button>
      </div>
      <label className="grid gap-1 text-xs font-bold uppercase tracking-[0.08em] text-[#81776d]">
        Способ оплаты
        <select value={payment} onChange={(event) => setPayment(event.target.value as FinancePayment | '')} className={`${inputClass} text-sm`}>
          <option value="">По кассе операции</option>
          <option value="cash">Всегда наличные</option>
          <option value="cashless">Всегда безналичные</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs font-bold uppercase tracking-[0.08em] text-[#81776d]">
        Основание
        <input value={basis} maxLength={200} onChange={(event) => setBasis(event.target.value)} placeholder="почему так" className={`${inputClass} text-sm`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryButtonClass} disabled={!row || rules.some((rule) => !rule.contains.trim() || !rule.row)} onClick={() => onSave({ row, commentRules: rules, payment: payment || null, basis })}>Сохранить</button>
        <button type="button" className={buttonClass} onClick={onCancel}>Отмена</button>
        {article.source === 'owner' && <button type="button" className={buttonClass} onClick={onReset}>Вернуть по умолчанию</button>}
      </div>
    </div>
  );
}

export default function FinanceMapping() {
  const [period, setPeriod] = useFinancePeriod();
  const [data, setData] = useState<MappingPayload | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [newRow, setNewRow] = useState<{ block: FinanceBlockId; title: string }>({ block: 'fixed', title: '' });
  const [renaming, setRenaming] = useState<{ key: string; title: string } | null>(null);

  const load = useCallback(async () => {
    if (!period) return;
    try {
      const response = await fetch(`/api/admin/finance/mapping?${new URLSearchParams(period)}`, { cache: 'no-store' });
      const payload = await readApiJson<MappingPayload>(response);
      if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось загрузить сопоставление.');
      setData(payload);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить сопоставление.');
    }
  }, [period]);
  useEffect(() => { void load(); }, [load]);

  const act = async (action: Record<string, unknown>, done = 'Сохранено, отчёт пересчитан.') => {
    setNotice('');
    try {
      const response = await fetch('/api/admin/finance/mapping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      });
      const payload = await readApiJson<{ ok: boolean; message?: string }>(response);
      if (!response.ok || !payload.ok) throw new Error(payload.message || 'Не удалось сохранить.');
      setNotice(done);
      setEditing(null);
      await load();
      return true;
    } catch (actError) {
      setNotice(actError instanceof Error ? actError.message : 'Не удалось сохранить.');
      return false;
    }
  };

  if (!period) return null;
  const rowTitle = (key: string | null) => {
    if (!key) return '—';
    if (key === SOLD) return 'Выручка по проданной позиции';
    if (key === TRANSFER) return 'Перевод (исключается)';
    const row = data?.rows.find((item) => item.key === key);
    const block = data?.blocks.find((item) => item.id === row?.block);
    return row ? `${block?.title ?? ''} → ${row.title}` : `${key} (строка удалена)`;
  };
  const ambiguous = data?.articles.filter((article) => article.status === 'ambiguous') ?? [];

  return (
    <section>
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <FinancePeriodPicker period={period} onChange={setPeriod} />
        <Link href={`/admin/finance?from=${period.from}&to=${period.to}`} className={buttonClass}>К отчёту</Link>
      </div>
      <p className="text-sm font-semibold leading-6 text-[#81776d]">
        Суммы — за выбранный период (доходы «+», расходы «−»). Правила хранятся по ID статьи YCLIENTS, поэтому переименование статьи их не ломает.
        Чтобы объединить несколько статей в одну строку, выберите для них одну и ту же строку. Изменения сразу пересчитывают все периоды.
        {data?.updatedAt && ` Последнее изменение: ${new Date(data.updatedAt).toLocaleString('ru-RU', { timeZone: 'Asia/Vladivostok' })}.`}
      </p>
      {error && <p className="mt-4 rounded-lg border border-[#f0b45e]/40 bg-[#2a1d0d] px-4 py-3 font-semibold text-[#f0b45e]">{error}</p>}
      {notice && <p className="mt-4 rounded-lg border border-[#d6a15f]/30 bg-[#15110d] px-4 py-3 font-semibold text-[#d6a15f]" role="status">{notice}</p>}
      {!data && !error && <p className="mt-4 text-lg font-semibold text-[#81776d]">Загрузка…</p>}
      {data && (
        <>
          {ambiguous.length > 0 && (
            <div className="mt-6 rounded-lg border border-[#f0a07a]/40 bg-[#1c130d] px-4 py-3 text-sm font-semibold leading-6 text-[#e2d9cc]">
              <p className="font-extrabold uppercase tracking-[0.08em] text-[#f0a07a]">Требуют согласования Owner</p>
              <ul className="mt-1 list-disc pl-5">
                {ambiguous.map((article) => <li key={article.id}>{article.titles[0] ?? `Статья ${article.id}`} (ID {article.id}) → {rowTitle(article.row)}: {article.basis}</li>)}
              </ul>
            </div>
          )}

          <h2 className={sectionTitle}>Статьи YCLIENTS</h2>
          <div className="overflow-x-auto rounded-lg border border-[#d6a15f]/25">
            <table className="w-full min-w-[1100px] border-collapse text-sm">
              <thead className="bg-[#201912] text-xs font-extrabold uppercase tracking-[0.08em] text-[#d6a15f]">
                <tr>
                  <th className={headCell}>ID</th><th className={headCell}>Название в YCLIENTS</th><th className={`${headCell} text-right`}>Опер.</th>
                  <th className={`${headCell} text-right`}>Нал</th><th className={`${headCell} text-right`}>Безнал</th>
                  <th className={headCell}>Строка отчёта</th><th className={headCell}>Основание</th><th className={headCell}>Статус</th><th className={headCell} />
                </tr>
              </thead>
              <tbody>
                {data.articles.map((article) => (
                  <tr key={article.id || 'none'} className={`border-t border-[#d6a15f]/10 ${article.count ? '' : 'opacity-60'}`}>
                    <td className={`${cell} font-mono text-xs text-[#81776d]`}>{article.id || '—'}</td>
                    <td className={`${cell} font-semibold text-[#f4eee4]`}>{article.titles.join(' / ') || '(нет операций за период)'}</td>
                    <td className={`${cell} text-right text-[#b9aea0]`}>{article.count}</td>
                    <td className={`${cell} whitespace-nowrap text-right tabular-nums`}>{formatMoney(article.cash)}</td>
                    <td className={`${cell} whitespace-nowrap text-right tabular-nums`}>{formatMoney(article.cashless)}</td>
                    <td className={`${cell} min-w-[260px] text-[#e2d9cc]`}>
                      {editing === article.id ? (
                        <ArticleEditor
                          article={article}
                          data={data}
                          onCancel={() => setEditing(null)}
                          onReset={() => void act({ type: 'resetArticle', articleId: article.id })}
                          onSave={(value) => void act({ type: 'setArticle', articleId: article.id, ...value })}
                        />
                      ) : (
                        <>
                          {rowTitle(article.row)}
                          {article.commentRules.map((rule) => <div key={`${rule.contains}-${rule.row}`} className="text-xs text-[#81776d]">«{rule.contains}» → {rowTitle(rule.row)}</div>)}
                          {article.payment && <div className="text-xs text-[#81776d]">Оплата: {article.payment === 'cash' ? 'всегда нал' : 'всегда безнал'}</div>}
                        </>
                      )}
                    </td>
                    <td className={`${cell} max-w-[280px] text-xs leading-5 text-[#b9aea0]`}>{article.basis}</td>
                    <td className={cell}><span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${STATUS[article.status].className}`}>{STATUS[article.status].title}</span></td>
                    <td className={cell}>
                      {article.id && editing !== article.id && <button type="button" className={buttonClass} onClick={() => setEditing(article.id)}>Изменить</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className={sectionTitle}>Услуги и товары (строки выручки)</h2>
          <div className="overflow-x-auto rounded-lg border border-[#d6a15f]/25">
            <table className="w-full min-w-[860px] border-collapse text-sm">
              <thead className="bg-[#201912] text-xs font-extrabold uppercase tracking-[0.08em] text-[#d6a15f]">
                <tr>
                  <th className={headCell}>Позиция</th><th className={headCell}>Ключ</th><th className={`${headCell} text-right`}>Опер.</th>
                  <th className={`${headCell} text-right`}>Нал</th><th className={`${headCell} text-right`}>Безнал</th><th className={headCell}>Строка отчёта</th><th className={headCell} />
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.key} className="border-t border-[#d6a15f]/10">
                    <td className={`${cell} font-semibold text-[#f4eee4]`}>{item.title}</td>
                    <td className={`${cell} font-mono text-xs text-[#81776d]`}>{item.key}</td>
                    <td className={`${cell} text-right text-[#b9aea0]`}>{item.count}</td>
                    <td className={`${cell} whitespace-nowrap text-right tabular-nums`}>{formatMoney(item.cash)}</td>
                    <td className={`${cell} whitespace-nowrap text-right tabular-nums`}>{formatMoney(item.cashless)}</td>
                    <td className={cell}>
                      {/^(service|good):\d+$/.test(item.key)
                        ? <RowSelect label={`Строка для ${item.title}`} rows={data.rows} blocks={data.blocks} value={item.row ?? ''} onChange={(row) => row && void act({ type: 'setItem', itemKey: item.key, row })} />
                        : <span className="text-xs text-[#f08a8a]">Запись не найдена — позицию не определить</span>}
                    </td>
                    <td className={`${cell} text-xs text-[#81776d]`}>
                      {item.source === 'owner' ? <button type="button" className={buttonClass} onClick={() => void act({ type: 'resetItem', itemKey: item.key })}>По умолчанию</button> : item.source === 'config' ? 'из справочника' : 'нет правила'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className={sectionTitle}>Свои строки отчёта</h2>
          <div className="grid gap-2">
            {data.rows.filter((row) => row.custom).map((row) => (
              <div key={row.key} className="flex flex-wrap items-center gap-2 rounded-lg bg-[#0f0c09] px-3 py-2">
                <span className="text-xs font-bold uppercase text-[#81776d]">{data.blocks.find((block) => block.id === row.block)?.title}</span>
                {renaming?.key === row.key ? (
                  <>
                    <input value={renaming.title} maxLength={200} onChange={(event) => setRenaming({ key: row.key, title: event.target.value })} className={`${inputClass} text-sm`} aria-label="Новое название" />
                    <button type="button" className={primaryButtonClass} onClick={() => void act({ type: 'renameRow', key: row.key, title: renaming.title }).then((ok) => ok && setRenaming(null))}>OK</button>
                  </>
                ) : (
                  <span className="font-semibold text-[#f4eee4]">{row.title}</span>
                )}
                <button type="button" className={buttonClass} onClick={() => setRenaming({ key: row.key, title: row.title })}>Переименовать</button>
                <button type="button" className={buttonClass} onClick={() => void act({ type: 'removeRow', key: row.key })}>Удалить</button>
              </div>
            ))}
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (newRow.title.trim()) void act({ type: 'addRow', ...newRow }, 'Строка добавлена.').then((ok) => ok && setNewRow({ ...newRow, title: '' }));
              }}
            >
              <select aria-label="Блок" value={newRow.block} onChange={(event) => setNewRow({ ...newRow, block: event.target.value as FinanceBlockId })} className={inputClass}>
                {data.blocks.map((block) => <option key={block.id} value={block.id}>{block.title}</option>)}
              </select>
              <input aria-label="Название новой строки" value={newRow.title} maxLength={200} placeholder="Название новой строки" onChange={(event) => setNewRow({ ...newRow, title: event.target.value })} className={`${inputClass} min-w-[240px]`} />
              <button type="submit" className={primaryButtonClass} disabled={!newRow.title.trim()}>Добавить строку</button>
            </form>
          </div>

          <h2 className={sectionTitle}>Кассы и счета: нал / безнал</h2>
          <div className="overflow-x-auto rounded-lg border border-[#d6a15f]/25">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead className="bg-[#201912] text-xs font-extrabold uppercase tracking-[0.08em] text-[#d6a15f]">
                <tr><th className={headCell}>ID</th><th className={headCell}>Касса</th><th className={headCell}>В YCLIENTS</th><th className={`${headCell} text-right`}>Опер.</th><th className={headCell}>В отчёте</th></tr>
              </thead>
              <tbody>
                {data.accounts.map((account) => (
                  <tr key={account.id} className="border-t border-[#d6a15f]/10">
                    <td className={`${cell} font-mono text-xs text-[#81776d]`}>{account.id}</td>
                    <td className={`${cell} font-semibold text-[#f4eee4]`}>{account.title}</td>
                    <td className={`${cell} text-[#b9aea0]`}>{account.isCash === null ? '—' : account.isCash ? 'наличная' : 'безналичная'}</td>
                    <td className={`${cell} text-right text-[#b9aea0]`}>{account.count}</td>
                    <td className={cell}>
                      <select
                        aria-label={`Способ оплаты для ${account.title}`}
                        value={account.overridden ? account.payment : ''}
                        onChange={(event) => void act({ type: 'setAccount', accountId: account.id, payment: event.target.value || null })}
                        className={`${inputClass} text-sm`}
                      >
                        <option value="">Как в YCLIENTS</option>
                        <option value="cash">Наличные</option>
                        <option value="cashless">Безналичные</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className={sectionTitle}>Нераспределённые операции ({data.unmappedOperations.length})</h2>
          {data.unmappedOperations.length === 0 ? (
            <p className="text-base font-semibold text-[#81776d]">За период все операции распределены.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[#d6a15f]/25">
              <table className="w-full min-w-[900px] border-collapse text-sm">
                <thead className="bg-[#201912] text-xs font-extrabold uppercase tracking-[0.08em] text-[#d6a15f]">
                  <tr><th className={headCell}>Дата</th><th className={headCell}>Операция</th><th className={headCell}>Статья</th><th className={`${headCell} text-right`}>Сумма</th><th className={headCell}>Касса</th><th className={headCell}>Комментарий</th><th className={headCell}>Источник</th><th className={headCell}>ID</th></tr>
                </thead>
                <tbody>
                  {data.unmappedOperations.map((op) => (
                    <tr key={op.id} className="border-t border-[#d6a15f]/10">
                      <td className={`${cell} whitespace-nowrap text-[#b9aea0]`}>{op.vladDateTime}</td>
                      <td className={`${cell} font-semibold text-[#f4eee4]`}>{op.name}{op.itemKey && <span className="ml-1 font-mono text-xs text-[#81776d]">{op.itemKey}</span>}</td>
                      <td className={`${cell} text-[#b9aea0]`}>{op.articleTitle} {op.articleId && `· ${op.articleId}`}</td>
                      <td className={`${cell} whitespace-nowrap text-right font-bold tabular-nums`}>{formatMoney(op.amount)}</td>
                      <td className={`${cell} text-[#b9aea0]`}>{op.accountTitle}</td>
                      <td className={`${cell} text-[#b9aea0]`}>{op.comment}</td>
                      <td className={`${cell} text-[#b9aea0]`}>{op.source}</td>
                      <td className={`${cell} font-mono text-xs text-[#81776d]`}>{op.id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
