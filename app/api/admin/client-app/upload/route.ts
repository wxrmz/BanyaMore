import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/adminAuth';
import { MAX_MEDIA_BYTES, readLimitedBody, saveMedia } from '@/lib/clientMedia';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const guard = await requireSession(request, { roles: ['owner', 'admin'], mutating: true });
  if (guard.response) return guard.response;

  const bytes = await readLimitedBody(request, MAX_MEDIA_BYTES);
  if (!bytes) return NextResponse.json({ ok: false, message: 'Файл больше 5 МБ.' }, { status: 413 });
  if (!bytes.byteLength) return NextResponse.json({ ok: false, message: 'Файл пустой.' }, { status: 400 });
  try {
    const name = await saveMedia(bytes);
    if (!name) return NextResponse.json({ ok: false, message: 'Нужен файл JPEG, PNG или WebP.' }, { status: 415 });
    return NextResponse.json({ ok: true, url: `/api/media/${name}` }, { status: 201 });
  } catch {
    console.error('Client media upload failed.');
    return NextResponse.json({ ok: false, message: 'Не удалось сохранить файл.' }, { status: 500 });
  }
}
