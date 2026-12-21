import { appJson, guardPublic } from '@/lib/clientApi';
import { listVisiblePosts } from '@/lib/clientContent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const blocked = guardPublic(request);
  if (blocked) return blocked;
  return appJson({ ok: true, posts: await listVisiblePosts() });
}
