'use client';

import { useEffect, useRef, useState } from 'react';
import type { DailyReport } from '@/lib/dashboardTypes';
import { buttonClass, primaryButtonClass, formatMoney } from '@/components/finance/FinanceShell';
import { REPORT_AMOUNT_GAP, REPORT_IMAGE_SPECS, reportImageLayout, wrapText, type ReportImageKind, type ReportImageRow } from '@/lib/reportImageLayout';
import { dateLabel } from './ThemedDatePicker';

const money = (value: number) => `${formatMoney(value)} ₽`;
const sections: Array<{ kind: ReportImageKind; label: string }> = [
  { kind: 'finance', label: 'Финансовые итоги' },
  { kind: 'expenses', label: 'Расшифровка расходов' },
  { kind: 'checks', label: 'Чеки' },
];
const colors = { page: '#0e0a07', card: '#0f0b08', border: '#7a5536', band: '#2a1f14', line: '#3e2d1d', text: '#f4eee4', comment: '#b9aea0', accent: '#f0b45e' };

function rowsFor(report: DailyReport, kind: ReportImageKind): ReportImageRow[] {
  if (kind === 'finance') return [
    { label: 'Приход', amount: money(report.income) },
    { label: 'Расход', amount: money(report.expense) },
    { label: 'Предоплаты', amount: money(report.prepayments) },
    { label: 'Безнал', amount: `${money(report.cashless)} (${money(report.terminal)})` },
    { label: 'Сдал', amount: money(report.surrendered) },
  ];
  if (kind === 'expenses') return [
    ...report.expenses.map((row) => ({ label: row.title, amount: money(row.amount), comment: row.comments?.join(' · ') || undefined })),
    { label: 'Всего расходов', amount: money(report.expense) },
  ];
  return [
    ...(report.checks ?? []).map((row) => ({ label: `${money(row.denomination)} × ${row.quantity}`, amount: money(row.total) })),
    ...(report.unclassifiedChecks ? [{ label: `КПП — ${money(report.unclassifiedChecks)} наличкой`, amount: money(report.unclassifiedChecks) }] : []),
    { label: 'Всего', amount: money((report.checks ?? []).reduce((sum, row) => sum + row.total, report.unclassifiedChecks ?? 0)) },
  ];
}

async function renderPng(report: DailyReport, kind: ReportImageKind) {
  await document.fonts?.ready;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Браузер не может сформировать изображение.');
  const measure = (text: string, font: string) => { ctx.font = font; return ctx.measureText(text).width; };
  const spec = REPORT_IMAGE_SPECS[kind];
  const rows = rowsFor(report, kind);
  const layout = reportImageLayout(kind, rows, measure);
  canvas.width = layout.width;
  canvas.height = layout.height;
  ctx.fillStyle = colors.page;
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.textBaseline = 'middle';

  if (kind === 'finance') {
    const font = '700 29px Inter, system-ui, sans-serif';
    ctx.fillStyle = colors.text;
    wrapText(`Отчёт за ${dateLabel(report.date).replace(/ (\d{4}) г\.$/, ' $1\u00a0г.')}`, spec.textRight - spec.textX + 4, font, measure).slice(0, 2)
      .forEach((line, index) => { ctx.font = font; ctx.fillText(line, spec.textX - 4, 98 + index * 32); });
  }

  const cardWidth = spec.cardRight - spec.cardX;
  const cardHeight = layout.height - spec.bottom - spec.cardTop;
  const total = layout.rows.at(-1);
  const clip = new Path2D();
  clip.roundRect(spec.cardX, spec.cardTop, cardWidth, cardHeight, 10);
  ctx.save();
  ctx.clip(clip);
  ctx.fillStyle = colors.card;
  ctx.fillRect(spec.cardX, spec.cardTop, cardWidth, cardHeight);
  ctx.fillStyle = colors.band;
  ctx.fillRect(spec.cardX, spec.cardTop, cardWidth, spec.header);
  if (total) ctx.fillRect(spec.cardX, total.y, cardWidth, total.height);
  ctx.restore();
  ctx.lineWidth = 1;
  ctx.strokeStyle = colors.line;
  ctx.beginPath();
  ctx.moveTo(spec.cardX, spec.cardTop + spec.header + 0.5);
  ctx.lineTo(spec.cardRight, spec.cardTop + spec.header + 0.5);
  if (total) { ctx.moveTo(spec.cardX, total.y + 0.5); ctx.lineTo(spec.cardRight, total.y + 0.5); }
  ctx.stroke();
  ctx.strokeStyle = colors.border;
  ctx.beginPath();
  ctx.roundRect(spec.cardX + 0.5, spec.cardTop + 0.5, cardWidth - 1, cardHeight - 1, 10);
  ctx.stroke();

  ctx.font = spec.headerFont;
  ctx.fillStyle = colors.accent;
  ctx.fillText(spec.title, spec.textX, spec.cardTop + spec.header / 2);

  layout.rows.forEach((placed, index) => {
    const row = rows[index];
    const isTotal = index === layout.rows.length - 1;
    if (index < layout.rows.length - 2) {
      ctx.strokeStyle = colors.line;
      ctx.beginPath();
      ctx.moveTo(spec.textX - 8, placed.y + placed.height + 0.5);
      ctx.lineTo(spec.textRight + 8, placed.y + placed.height + 0.5);
      ctx.stroke();
    }
    const top = isTotal ? placed.y + placed.height / 2 : placed.y + spec.rowTop + spec.line / 2;
    const labelFont = isTotal ? spec.amountFont : spec.labelFont;
    ctx.font = labelFont;
    ctx.fillStyle = isTotal ? colors.accent : colors.text;
    placed.lines.forEach((line, lineIndex) => ctx.fillText(line, spec.textX, top + lineIndex * spec.line));
    ctx.font = spec.commentFont;
    ctx.fillStyle = colors.comment;
    const commentTop = top + placed.lines.length * spec.line - spec.line / 2 + spec.commentLine / 2;
    placed.commentLines.forEach((line, lineIndex) => ctx.fillText(line, spec.textX, commentTop + lineIndex * spec.commentLine));
    const room = spec.textRight - spec.textX - Math.max(...placed.lines.map((line) => measure(line, labelFont))) - REPORT_AMOUNT_GAP;
    let size = Number(/(\d+)px/.exec(spec.amountFont)?.[1] ?? 17);
    while (size > 10 && measure(row.amount, spec.amountFont.replace(/\d+px/, `${size}px`)) > room) size -= 1;
    ctx.font = spec.amountFont.replace(/\d+px/, `${size}px`);
    ctx.fillStyle = isTotal ? colors.accent : colors.text;
    ctx.textAlign = 'right';
    ctx.fillText(row.amount, spec.textRight, top);
    ctx.textAlign = 'left';
  });

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Не удалось создать PNG.')), 'image/png');
  });
}

export default function DailyReportImages({ report, validUntil, deadline }: {
  report: DailyReport; validUntil?: string | null; deadline?: number | null;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ReportImageKind>('finance');
  const [image, setImage] = useState<{ kind: ReportImageKind; blob: Blob } | null>(null);
  const [message, setMessage] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const expired = () => (deadline != null && performance.now() >= deadline) || Boolean(validUntil && Date.now() >= Date.parse(validUntil));
  const label = sections.find((section) => section.kind === kind)!.label;
  const fileName = `${label} ${report.date.split('-').reverse().join('.')}.png`;

  useEffect(() => {
    if (!open) return;
    let alive = true;
    renderPng(report, kind)
      .then((blob) => { if (alive) setImage({ kind, blob }); })
      .catch((cause) => { if (alive) setMessage(cause instanceof Error ? cause.message : 'Не удалось сформировать PNG.'); });
    return () => { alive = false; };
  }, [open, kind, report]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const ready = open && image?.kind === kind ? image.blob : null;
  const download = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const allowed = () => {
    if (!expired()) return true;
    setOpen(false);
    setImage(null);
    setMessage('Доступ к этой дате закрыт.');
    return false;
  };
  const save = () => {
    if (!ready || !allowed()) return;
    download(ready);
    setMessage('');
    setOpen(false);
  };
  const share = async () => {
    if (!ready || !allowed()) return;
    const file = new File([ready], fileName, { type: 'image/png' });
    setOpen(false);
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        setMessage('');
        return;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
      }
    }
    download(ready);
    setMessage('Сохранение в галерею недоступно в этом браузере — файл скачан');
  };

  return <div ref={root} className="relative my-3">
    <button type="button" className={`${buttonClass} gap-2 active:scale-[0.97]`} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { setMessage(''); if (allowed()) setOpen((value) => !value); }}>
      Выгрузить
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`}>
        <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
    {open && <div role="dialog" aria-label="Выгрузка отчёта"
      className="admin-control-enter absolute left-0 top-full z-30 mt-2 w-[min(20rem,calc(100vw-3rem))] origin-top-left rounded-lg border border-[#d6a15f]/35 bg-[#15110d] p-2 shadow-[0_18px_40px_rgba(0,0,0,0.55)]">
      <fieldset>
        <legend className="px-2 pb-1 pt-1 text-xs font-extrabold uppercase tracking-[0.12em] text-[#b9aea0]">Раздел</legend>
        {sections.map((section) => <label key={section.kind}
          className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md px-2 text-[15px] font-bold transition-colors ${kind === section.kind ? 'bg-[#d6a15f]/10 text-[#f4eee4]' : 'text-[#b9aea0] hover:bg-[#d6a15f]/5 hover:text-[#f4eee4]'}`}>
          <input type="radio" name="report-image-kind" value={section.kind} checked={kind === section.kind}
            onChange={() => setKind(section.kind)} className="h-4 w-4 accent-[#d6a15f]" />
          {section.label}
        </label>)}
      </fieldset>
      <div className="mt-2 grid gap-2 border-t border-[#d6a15f]/20 pt-2">
        <button type="button" className={`${primaryButtonClass} active:scale-[0.97]`} disabled={!ready} onClick={save}>Скачать</button>
        <button type="button" className={`${buttonClass} active:scale-[0.97]`} disabled={!ready} onClick={() => void share()}>Сохранить в галерею</button>
      </div>
    </div>}
    {message && <p role="status" className="mt-2 text-sm font-semibold text-[#b9aea0]">{message}</p>}
  </div>;
}
