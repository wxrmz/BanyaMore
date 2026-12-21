import { randomBytes } from 'crypto';
import { mkdir, readFile, writeFile } from 'fs/promises';
import path from 'path';

export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
const NAME = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
export const MEDIA_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
export type MediaExt = keyof typeof MEDIA_TYPES;

export const isMediaName = (value: unknown): value is string => typeof value === 'string' && NAME.test(value);

export function detectImageType(bytes: Uint8Array): MediaExt | null {
  const at = (offset: number, signature: number[]) => signature.every((byte, index) => bytes[offset + index] === byte);
  if (bytes.length >= 3 && at(0, [0xff, 0xd8, 0xff])) return 'jpg';
  if (bytes.length >= 8 && at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (bytes.length >= 12 && at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'webp';
  return null;
}

const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

function stripJpeg(bytes: Uint8Array): Uint8Array[] | null {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let pos = 2;
  while (pos + 1 < bytes.length) {
    if (bytes[pos] !== 0xff) return null;
    const marker = bytes[pos + 1];
    if (marker === 0xff) {
      pos += 1;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) {
      parts.push(bytes.subarray(pos));
      return parts;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(bytes.subarray(pos, pos + 2));
      pos += 2;
      continue;
    }
    if (pos + 3 >= bytes.length) return null;
    const end = pos + 2 + ((bytes[pos + 2] << 8) | bytes[pos + 3]);
    if (end < pos + 4 || end > bytes.length) return null;
    if (marker !== 0xe1 && marker !== 0xed) parts.push(bytes.subarray(pos, end));
    pos = end;
  }
  return null;
}

const PNG_METADATA = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt']);

function stripPng(bytes: Uint8Array): Uint8Array[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const end = pos + 12 + view.getUint32(pos);
    if (end > bytes.length) return null;
    const type = ascii(bytes, pos + 4, pos + 8);
    if (!PNG_METADATA.has(type)) parts.push(bytes.subarray(pos, end));
    if (type === 'IEND') return parts;
    pos = end;
  }
  return null;
}

function stripWebp(bytes: Uint8Array): Uint8Array[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffEnd = 8 + view.getUint32(4, true);
  if (riffEnd > bytes.length) return null;
  const header = Uint8Array.from(bytes.subarray(0, 12));
  const parts: Uint8Array[] = [header];
  let pos = 12;
  while (pos + 8 <= riffEnd) {
    const size = view.getUint32(pos + 4, true);
    const end = pos + 8 + size + (size % 2);
    if (end > riffEnd) return null;
    const type = ascii(bytes, pos, pos + 4);
    if (type === 'VP8X' && size >= 1) {
      const chunk = Uint8Array.from(bytes.subarray(pos, end));
      chunk[8] &= ~0x0c;
      parts.push(chunk);
    } else if (type !== 'EXIF' && type !== 'XMP ') {
      parts.push(bytes.subarray(pos, end));
    }
    pos = end;
  }
  if (pos !== riffEnd || parts.length < 2) return null;
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  new DataView(header.buffer).setUint32(4, total - 8, true);
  return parts;
}

export function stripImageMetadata(bytes: Uint8Array, ext: MediaExt): Buffer | null {
  const parts = ext === 'jpg' ? stripJpeg(bytes) : ext === 'png' ? stripPng(bytes) : stripWebp(bytes);
  return parts ? Buffer.concat(parts) : null;
}

const UPLOADS_DIR = path.join(/*turbopackIgnore: true*/ process.cwd(), 'data', 'uploads');

export function mediaPath(name: string): string | null {
  if (!isMediaName(name)) return null;
  const file = path.resolve(UPLOADS_DIR, name);
  return file.startsWith(UPLOADS_DIR + path.sep) ? file : null;
}

export async function saveMedia(bytes: Uint8Array): Promise<string | null> {
  const ext = detectImageType(bytes);
  if (!ext || bytes.byteLength > MAX_MEDIA_BYTES) return null;
  const clean = stripImageMetadata(bytes, ext);
  if (!clean) return null;
  const name = `${randomBytes(16).toString('hex')}.${ext}`;
  await mkdir(UPLOADS_DIR, { recursive: true, mode: 0o700 });
  await writeFile(/*turbopackIgnore: true*/ path.join(UPLOADS_DIR, name), clean, { flag: 'wx', mode: 0o600 });
  return name;
}

export async function readMedia(name: string): Promise<{ bytes: Buffer; type: string } | null> {
  const file = mediaPath(name);
  if (!file) return null;
  try {
    return { bytes: await readFile(/*turbopackIgnore: true*/ file), type: MEDIA_TYPES[name.split('.').pop() as MediaExt] };
  } catch {
    return null;
  }
}

export async function readLimitedBody(request: Request, limit = MAX_MEDIA_BYTES): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
