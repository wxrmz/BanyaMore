'use client';

import AdminGate from '@/components/admin/AdminGate';
import AdminKitchen from '@/components/kitchen/AdminKitchen';

export default function AdminKitchenPage() {
  return (
    <AdminGate roles={['owner', 'director', 'admin']}>
      {() => (
        <div className="mx-auto grid w-full max-w-3xl gap-6">
          <h1 className="text-2xl font-extrabold sm:text-3xl">Кухня</h1>
          <AdminKitchen />
        </div>
      )}
    </AdminGate>
  );
}
