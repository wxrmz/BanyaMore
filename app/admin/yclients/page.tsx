import Link from 'next/link';
import AdminNav from '@/components/admin/AdminNav';
import YclientsWorkbench from '@/components/admin/YclientsWorkbench';
import { getAdminSession } from '@/lib/adminAuth';
import { DEFAULT_BATHS } from '@/lib/yclientsConfig';
import { vladivostokDate } from '@/lib/vladivostokTime';

export default async function YclientsPage() {
  const role = (await getAdminSession())?.role;
  const allowed = role === 'admin' || role === 'owner' || role === 'director';
  return <main className="admin-page min-h-screen bg-[#080706] p-4 text-[#f4eee4] sm:p-6">
    <div className="mx-auto max-w-[1500px]">
      <AdminNav />
      <h1 className="mb-4 text-2xl font-extrabold">YCLIENTS</h1>
      {allowed
        ? <YclientsWorkbench today={vladivostokDate()} limited={role === 'admin'} baths={DEFAULT_BATHS.map((bath) => ({
          id: bath.id, title: bath.title, staffId: bath.staffId, tariffs: bath.bookingServices,
        }))} />
        : <p>Для работы с журналом <Link href="/admin/calendar-note" className="underline">войдите в админку</Link>.</p>}
    </div>
  </main>;
}
