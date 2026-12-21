import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { readBody } from '@/lib/clientApi';
import { createWorker, listWorkers, WorkerInputError } from '@/lib/workers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const guard = await requireSession(request, { roles: ['owner', 'admin'] });
  if (guard.response) return guard.response;

  return NextResponse.json({ ok: true, workers: await listWorkers() });
}

export async function POST(request: Request) {
  const guard = await requireSession(request, { roles: ['owner'] });
  if (guard.response) return guard.response;

  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;

  const { login, name, password, permissions } = parsed.body;
  try {
    const worker = await createWorker({
      login: login as string,
      name: name as string,
      password: password as string,
      permissions: permissions as { cleaning: boolean; kitchen: boolean; schedule?: boolean },
    });
    return NextResponse.json({ ok: true, worker }, { status: 201 });
  } catch (error) {
    if (error instanceof WorkerInputError) {
      return NextResponse.json({ ok: false, message: error.message }, { status: 400 });
    }
    console.error('Worker create failed.');
    return NextResponse.json({ ok: false, message: 'Не удалось сохранить.' }, { status: 500 });
  }
}
