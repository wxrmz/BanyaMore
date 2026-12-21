import { after } from 'next/server';
import { announcePosts } from '@/lib/clientAlerts';
import { requireSession } from '@/lib/adminAuth';
import { appJson, readBody } from '@/lib/clientApi';
import { deletePost, PostInputError, updatePost } from '@/lib/clientContent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => appJson({ ok: false, message: 'Публикация не найдена.' }, 404);

export async function PATCH(request: Request, { params }: Context) {
  const guard = await requireSession(request, { roles: ['owner'] });
  if (guard.response) return guard.response;
  const { id } = await params;
  if (!UUID.test(id)) return notFound();
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  try {
    const post = await updatePost(id, parsed.body);
    if (post) after(() => announcePosts());
    return post ? appJson({ ok: true, post }) : notFound();
  } catch (error) {
    if (error instanceof PostInputError) return appJson({ ok: false, message: error.message }, 400);
    console.error('Client post update failed.');
    return appJson({ ok: false, message: 'Не удалось сохранить.' }, 500);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const guard = await requireSession(request, { roles: ['owner'] });
  if (guard.response) return guard.response;
  const { id } = await params;
  if (!UUID.test(id)) return notFound();
  return (await deletePost(id)) ? appJson({ ok: true }) : notFound();
}
