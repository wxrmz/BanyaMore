import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { readBody } from '@/lib/clientApi';
import { deleteWorker, updateWorker, WorkerInputError } from '@/lib/workers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => NextResponse.json({ ok: false, message: 'Работник не найден.' }, { status: 404 });

export async function PATCH(request: Request, { params }: Context) {
  const guard = await requireSession(request, { roles: ['owner', 'admin'] });
  if (guard.response) return guard.response;
  const { id } = await params;
  if (!UUID.test(id)) return notFound();

  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;

  const { name, password, permissions, disabled } = parsed.body;
  if (guard.session.role === 'admin' && (name !== undefined || password !== undefined || disabled !== undefined || permissions === undefined)) {
    return NextResponse.json({ ok: false, message: 'Администратор может менять только разрешения работника.' }, { status: 403 });
  }
  try {
    const worker = await updateWorker(id, {
      name: name as string | undefined,
      password: password as string | undefined,
      permissions: permissions as { cleaning: boolean; kitchen: boolean; schedule?: boolean } | undefined,
      disabled: disabled as boolean | undefined,
    });
    return worker ? NextResponse.json({ ok: true, worker }) : notFound();
  } catch (error) {
    if (error instanceof WorkerInputError) {
      return NextResponse.json({ ok: false, message: error.message }, { status: 400 });
    }
    console.error('Worker update failed.');
    return NextResponse.json({ ok: false, message: 'Не удалось сохранить.' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const guard = await requireSession(request, { roles: ['owner'] });
  if (guard.response) return guard.response;
  const { id } = await params;
  if (!UUID.test(id)) return notFound();

  return (await deleteWorker(id)) ? NextResponse.json({ ok: true }) : notFound();
}
