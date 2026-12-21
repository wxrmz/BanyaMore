'use client';

import AdminGate from '@/components/admin/AdminGate';
import TeamTasks from '@/components/team/TeamTasks';

export default function AdminTasksPage() {
  return (
    <AdminGate roles={['owner', 'director', 'admin']}>
      {() => (
        <div className="mx-auto grid w-full min-w-0 max-w-3xl">
          <TeamTasks headingAs="h1" />
        </div>
      )}
    </AdminGate>
  );
}
