import Link from 'next/link';
import AdminNav from '@/components/admin/AdminNav';
import { getAdminSession } from '@/lib/adminAuth';
import { listAdminOperations } from '@/lib/adminOperationHistory';
import { VLADIVOSTOK_TIME_ZONE } from '@/lib/vladivostokTime';

export default async function OperationHistoryPage({ searchParams }: { searchParams: Promise<{ offset?: string }> }) {
  const session = await getAdminSession();
  const allowed = session?.role === 'owner' || session?.role === 'director';
  const value = Number((await searchParams).offset ?? 0);
  const offset = Number.isSafeInteger(value) && value > 0 ? value : 0;
  const result = allowed ? await listAdminOperations(offset, 50) : null;
  const dateTime = new Intl.DateTimeFormat('ru-RU', { timeZone: VLADIVOSTOK_TIME_ZONE, dateStyle: 'short', timeStyle: 'medium' });
  return <main className="admin-page min-h-screen bg-[#080706] p-4 text-[#f4eee4] sm:p-8">
    <div className="mx-auto max-w-[1500px]">
      <AdminNav />
      <h1 className="mb-4 text-2xl font-extrabold">История операций</h1>
      {!result ? <p>Раздел доступен владельцу и директору. <Link className="underline" href="/admin/calendar-note">Войти</Link></p>
        : !result.entries.length ? <p>Записей нет.</p> : <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead><tr>{['Время (Владивосток)', 'Сотрудник', 'Действие', 'ID', 'Детали'].map((title) => <th key={title} className="p-3" scope="col">{title}</th>)}</tr></thead>
            <tbody>{result.entries.map((entry) => <tr key={entry.key} className="border-t border-white/20 align-top">
              <td className="p-3">{dateTime.format(new Date(entry.at))}</td><td className="p-3">{entry.actor}</td><td className="p-3">{entry.action}</td><td className="p-3">{entry.entityId}</td>
              <td className="p-3">{Object.entries(entry.fields).map(([key, field]) => <div key={key}>{key} · {field}</div>)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      {result && <nav aria-label="Страницы истории" className="mt-4 flex gap-4">
        {offset > 0 && <Link href={`/admin/operation-history?offset=${Math.max(0, offset - 50)}`} className="underline">Назад</Link>}
        {result.more && <Link href={`/admin/operation-history?offset=${offset + 50}`} className="underline">Дальше</Link>}
      </nav>}
    </div>
  </main>;
}
