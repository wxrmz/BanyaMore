'use client';

import AdminGate from '@/components/admin/AdminGate';
import TeamChat from '@/components/team/TeamChat';

export default function AdminTeamChatPage() {
  return (
    <AdminGate roles={['owner', 'director', 'admin']}>
      {() => (
        <div className="mx-auto grid w-full min-w-0 max-w-3xl">
          <TeamChat headingAs="h1" />
        </div>
      )}
    </AdminGate>
  );
}
