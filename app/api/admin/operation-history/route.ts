import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { listAdminOperations } from '@/lib/adminOperationHistory';

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: ['owner', 'director'] });
  if (guard.response) return guard.response;
  const offset = Number(new URL(request.url).searchParams.get('offset') ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return NextResponse.json({ ok: false, message: 'Некорректная страница.' }, { status: 400 });
  }
  return NextResponse.json({ ok: true, ...await listAdminOperations(offset, 50) });
}
