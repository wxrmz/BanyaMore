import { randomUUID } from 'crypto';
import { readJson, updateJson } from './jsonStore.ts';
import { isMediaName } from './clientMedia.ts';

export const POST_TYPES = ['event', 'news', 'offer'] as const;
export type PostType = (typeof POST_TYPES)[number];
export const POST_STATUSES = ['draft', 'published', 'hidden', 'archived'] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export type ClientPost = {
  id: string;
  type: PostType;
  title: string;
  body: string;
  image?: string;
  eventStart?: string;
  eventEnd?: string;
  price?: string;
  conditions?: string;
  ctaUrl?: string;
  publishAt?: string;
  visibleUntil?: string;
  status: PostStatus;
  createdAt: string;
  updatedAt: string;
};

export class PostInputError extends Error {}

const FILE = 'client-content.json';
const MAX_POSTS = 1_000;
const LOCAL_DATETIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

type ContentFile = { posts: ClientPost[]; pending?: string[]; announced?: string[] };
const empty = (): ContentFile => ({ posts: [] });
const listOf = (file: ContentFile) => (Array.isArray(file.posts) ? file.posts : []);

export const localDateTimeToMs = (value: string) => Date.parse(`${value}:00+10:00`);

export function sanitizeCtaUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const url = value.trim();
  if (!url || url.length > 500) return undefined;
  if (/^\/app(?:[/?#]|$)/.test(url) && !/[\s\\]/.test(url)) return url;
  try {
    const parsed = new URL(url);
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password) return parsed.toString();
  } catch {
  }
  return undefined;
}

const text = (value: unknown, max: number, label: string, required = false) => {
  if (value === undefined || value === null || value === '') {
    if (required) throw new PostInputError(`Заполните поле «${label}».`);
    return undefined;
  }
  if (typeof value !== 'string') throw new PostInputError(`Некорректное поле «${label}».`);
  const clean = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (required && !clean) throw new PostInputError(`Заполните поле «${label}».`);
  if (clean.length > max) throw new PostInputError(`Поле «${label}» длиннее ${max} символов.`);
  return clean || undefined;
};

const dateTime = (value: unknown, label: string) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !LOCAL_DATETIME.test(value) || Number.isNaN(localDateTimeToMs(value))) {
    throw new PostInputError(`Некорректная дата «${label}».`);
  }
  return value;
};

export function sanitizePostInput(input: unknown): Omit<ClientPost, 'id' | 'createdAt' | 'updatedAt'> {
  if (!input || typeof input !== 'object') throw new PostInputError('Некорректные данные.');
  const source = input as Record<string, unknown>;
  if (!POST_TYPES.includes(source.type as PostType)) throw new PostInputError('Выберите тип публикации.');
  if (!POST_STATUSES.includes(source.status as PostStatus)) throw new PostInputError('Некорректный статус.');
  const image = source.image === undefined || source.image === null || source.image === '' ? undefined : source.image;
  if (image !== undefined && (typeof image !== 'string' || !image.startsWith('/api/media/') || !isMediaName(image.slice('/api/media/'.length)))) {
    throw new PostInputError('Некорректное изображение.');
  }
  const rawCta = source.ctaUrl === undefined || source.ctaUrl === null ? '' : String(source.ctaUrl).trim();
  const ctaUrl = sanitizeCtaUrl(rawCta);
  if (rawCta && !ctaUrl) throw new PostInputError('Ссылка должна начинаться с https://, http:// или /app.');

  const post = {
    type: source.type as PostType,
    status: source.status as PostStatus,
    title: text(source.title, 140, 'Заголовок', true) as string,
    body: text(source.body, 5_000, 'Текст', true) as string,
    image: image as string | undefined,
    eventStart: dateTime(source.eventStart, 'Начало'),
    eventEnd: dateTime(source.eventEnd, 'Окончание'),
    price: text(source.price, 100, 'Стоимость'),
    conditions: text(source.conditions, 1_000, 'Условия'),
    ctaUrl,
    publishAt: dateTime(source.publishAt, 'Дата публикации'),
    visibleUntil: dateTime(source.visibleUntil, 'Актуально до'),
  };
  if (post.eventStart && post.eventEnd && localDateTimeToMs(post.eventEnd) < localDateTimeToMs(post.eventStart)) {
    throw new PostInputError('Окончание раньше начала.');
  }
  if (post.publishAt && post.visibleUntil && localDateTimeToMs(post.visibleUntil) <= localDateTimeToMs(post.publishAt)) {
    throw new PostInputError('«Актуально до» должно быть позже даты публикации.');
  }
  return Object.fromEntries(Object.entries(post).filter(([, value]) => value !== undefined)) as Omit<ClientPost, 'id' | 'createdAt' | 'updatedAt'>;
}

export function isPostVisible(post: ClientPost, nowMs = Date.now()) {
  if (post.status !== 'published') return false;
  if (post.publishAt && localDateTimeToMs(post.publishAt) > nowMs) return false;
  if (post.visibleUntil && localDateTimeToMs(post.visibleUntil) <= nowMs) return false;
  if (post.type === 'event') {
    if (post.eventEnd) return localDateTimeToMs(post.eventEnd) > nowMs;
    if (post.eventStart) return localDateTimeToMs(`${post.eventStart.slice(0, 10)}T23:59`) > nowMs;
  }
  return true;
}

const publishedMs = (post: ClientPost) => (post.publishAt ? localDateTimeToMs(post.publishAt) : Date.parse(post.createdAt));

export const sortForClient = (left: ClientPost, right: ClientPost) =>
  left.type !== right.type
    ? left.type.localeCompare(right.type)
    : left.type === 'event'
      ? (left.eventStart ?? '9999').localeCompare(right.eventStart ?? '9999')
      : publishedMs(right) - publishedMs(left);

export async function listPosts(): Promise<ClientPost[]> {
  return listOf(await readJson<ContentFile>(FILE, empty())).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export async function listVisiblePosts(nowMs = Date.now()): Promise<ClientPost[]> {
  return listOf(await readJson<ContentFile>(FILE, empty())).filter((post) => isPostVisible(post, nowMs)).sort(sortForClient);
}

export async function getPost(id: string): Promise<ClientPost | null> {
  return listOf(await readJson<ContentFile>(FILE, empty())).find((post) => post.id === id) ?? null;
}

export async function createPost(input: unknown): Promise<ClientPost> {
  const fields = sanitizePostInput(input);
  const now = new Date().toISOString();
  const post: ClientPost = { ...fields, id: randomUUID(), createdAt: now, updatedAt: now };
  await updateJson<ContentFile>(FILE, empty(), (file) => {
    const list = listOf(file);
    if (list.length >= MAX_POSTS) throw new PostInputError('Слишком много публикаций: удалите архивные.');
    list.push(post);
    if (post.status === 'published') (file.pending ??= []).push(post.id);
    file.posts = list;
  });
  return post;
}

export async function updatePost(id: string, input: unknown): Promise<ClientPost | null> {
  const fields = sanitizePostInput(input);
  return updateJson<ContentFile, ClientPost | null>(FILE, empty(), (file) => {
    const list = listOf(file);
    const index = list.findIndex((post) => post.id === id);
    if (index < 0) return null;
    const previous = list[index];
    const { id: keptId, createdAt } = previous;
    if (fields.status === 'published' && !file.announced?.includes(id) && !file.pending?.includes(id)
      && (previous.status !== 'published' || (previous.publishAt && localDateTimeToMs(previous.publishAt) > Date.now()))) {
      (file.pending ??= []).push(id);
    }
    list[index] = { ...fields, id: keptId, createdAt, updatedAt: new Date().toISOString() };
    file.posts = list;
    return list[index];
  });
}

export async function deletePost(id: string): Promise<boolean> {
  return updateJson<ContentFile, boolean>(FILE, empty(), (file) => {
    const list = listOf(file);
    file.posts = list.filter((post) => post.id !== id);
    file.pending = file.pending?.filter(key => key !== id);
    file.announced = file.announced?.filter(key => key !== id);
    return file.posts.length !== list.length;
  });
}

export async function claimPublications(now = Date.now()) {
  const due = (file: ContentFile) => listOf(file).filter(p => file.pending?.includes(p.id) && isPostVisible(p, now));
  if (!due(await readJson<ContentFile>(FILE, empty())).length) return [];
  return updateJson<ContentFile, ClientPost[]>(FILE, empty(), file => {
    const posts = due(file);
    const ids = new Set(posts.map(p => p.id));
    file.pending = file.pending?.filter(id => !ids.has(id));
    file.announced = [...(file.announced ?? []), ...ids];
    return posts;
  });
}
