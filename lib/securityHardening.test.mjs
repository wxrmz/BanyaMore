import assert from 'node:assert/strict';
import test from 'node:test';
import { getClientIp, getClientRateLimitKey, rateLimitKeyForIp } from './clientIp.ts';
import { stripImageMetadata } from './clientMedia.ts';
import { createRateLimiter } from './rateLimit.ts';

const req = (headers) => new Request('https://example.test/api', { headers });

test('client IP cannot be spoofed through the first X-Forwarded-For entry', () => {
  assert.equal(getClientIp(req({ 'x-forwarded-for': '1.1.1.1, 203.0.113.7' })), '203.0.113.7');
  assert.equal(getClientIp(req({ 'x-real-ip': '198.51.100.2', 'x-forwarded-for': '1.1.1.1' })), '198.51.100.2');
  assert.equal(getClientIp(req({})), 'local');
});

test('rate limiter blocks after the limit and resets after the window', () => {
  const hit = createRateLimiter({ limit: 2, windowMs: 1000 });
  assert.equal(hit('a', 0), 0);
  assert.equal(hit('a', 10), 0);
  assert.ok(hit('a', 20) > 0);
  assert.equal(hit('b', 20), 0);
  assert.equal(hit('a', 1001), 0);
});

test('rate-limit key groups IPv6 by /64 and unwraps IPv4-mapped addresses', () => {
  assert.equal(rateLimitKeyForIp('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
  assert.equal(rateLimitKeyForIp('2001:DB8:1:2:bbbb:cccc:dddd:eeee'), '2001:db8:1:2::/64');
  assert.equal(rateLimitKeyForIp('[2001:db8::5%eth0]'), '2001:db8:0:0::/64');
  assert.equal(rateLimitKeyForIp('::1'), '0:0:0:0::/64');
  assert.equal(rateLimitKeyForIp('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(rateLimitKeyForIp('::ffff:cb00:7107'), '203.0.113.7');
  assert.equal(rateLimitKeyForIp('64:ff9b::1.2.3.4'), '64:ff9b:0:0::/64');
  assert.equal(rateLimitKeyForIp('203.0.113.7'), '203.0.113.7');
  assert.equal(rateLimitKeyForIp('local'), 'local');
  assert.equal(getClientRateLimitKey(req({ 'x-real-ip': '2001:db8:1:2::99' })), '2001:db8:1:2::/64');
});

const bytes = (...parts) => Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
const be16 = (value) => [value >> 8, value & 255];
const be32 = (value) => { const buffer = Buffer.alloc(4); buffer.writeUInt32BE(value); return buffer; };
const le32 = (value) => { const buffer = Buffer.alloc(4); buffer.writeUInt32LE(value); return buffer; };
const jpegSegment = (marker, payload) => bytes([0xff, marker, ...be16(payload.length + 2)], payload);

test('JPEG upload loses APP1/APP13 but keeps APP0, ICC and the scan data', () => {
  const app0 = jpegSegment(0xe0, 'JFIF\0');
  const icc = jpegSegment(0xe2, 'ICC_PROFILE\0');
  const scan = bytes([0xff, 0xda, 0, 4, 1, 2, 0xff, 0xe1, 9, 9, 0xff, 0xd9]);
  const input = bytes([0xff, 0xd8], app0, jpegSegment(0xe1, 'Exif\0\0GPS'), icc, jpegSegment(0xed, 'Photoshop'), scan);
  assert.deepEqual(stripImageMetadata(input, 'jpg'), bytes([0xff, 0xd8], app0, icc, scan));
  assert.equal(stripImageMetadata(bytes([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1]), 'jpg'), null);
  assert.equal(stripImageMetadata(bytes([0xff, 0xd8], app0), 'jpg'), null);
});

const pngChunk = (type, data) => bytes(be32(data.length), type, data, [0, 0, 0, 0]);
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

test('PNG upload loses text and eXIf chunks', () => {
  const ihdr = pngChunk('IHDR', Buffer.alloc(13));
  const idat = pngChunk('IDAT', 'pixels');
  const iend = pngChunk('IEND', '');
  const input = bytes(PNG_SIGNATURE, ihdr, pngChunk('eXIf', 'gps'), pngChunk('tEXt', 'a\0b'), pngChunk('iTXt', 'x'), pngChunk('zTXt', 'y'), idat, iend);
  assert.deepEqual(stripImageMetadata(input, 'png'), bytes(PNG_SIGNATURE, ihdr, idat, iend));
  assert.equal(stripImageMetadata(bytes(PNG_SIGNATURE, ihdr, idat), 'png'), null);
  assert.equal(stripImageMetadata(bytes(PNG_SIGNATURE, be32(999), 'IDAT'), 'png'), null);
});

const riffChunk = (type, data) => bytes(type, le32(data.length), data, data.length % 2 ? [0] : []);
const webp = (...chunks) => { const body = bytes('WEBP', ...chunks); return bytes('RIFF', le32(body.length), body); };

test('WebP upload loses EXIF/XMP chunks, VP8X flags and RIFF size are fixed', () => {
  const vp8x = (flags) => riffChunk('VP8X', [flags, 0, 0, 0, 1, 0, 0, 1, 0, 0]);
  const image = riffChunk('VP8 ', 'frame');
  const input = webp(vp8x(0x2c), riffChunk('ICCP', 'icc'), image, riffChunk('EXIF', 'gps'), riffChunk('XMP ', '<x/>'));
  assert.deepEqual(stripImageMetadata(input, 'webp'), webp(vp8x(0x20), riffChunk('ICCP', 'icc'), image));
  assert.deepEqual(stripImageMetadata(webp(image), 'webp'), webp(image));
  assert.equal(stripImageMetadata(bytes('RIFF', le32(100), 'WEBP'), 'webp'), null);
  assert.equal(stripImageMetadata(webp(bytes('VP8 ', le32(50), 'short')), 'webp'), null);
});

test('mutations require a verifiable source and reject contradictory browser metadata', async () => {
  const { isSameOriginRequest } = await import('./adminRequestOrigin.ts');
  const post = headers => isSameOriginRequest(new Request('https://example.test/api', { method: 'POST', headers }));
  assert.equal(post({}), false);
  assert.equal(post({ 'sec-fetch-site': 'same-origin' }), true);
  assert.equal(post({ origin: 'https://example.test', 'sec-fetch-site': 'cross-site' }), false);
  assert.equal(post({ origin: 'null', 'sec-fetch-site': 'same-origin' }), false);
  assert.equal(post({ referer: 'https://example.test/app' }), true);
});

test('fixed windows expire independently, reset after sign-in and remain bounded', async () => {
  const { createWindowCounter } = await import('./rateLimit.ts');
  const counter = createWindowCounter({ limit: 1, windowMs: 1000 });
  for (let i = 0; i <= 10000; i++) counter.hit(String(i), 0);
  assert.equal(counter.blocked('0', 1), false);
  assert.equal(counter.blocked('1', 1), true);
  counter.clear('1');
  assert.equal(counter.hit('1', 500), 0);
  assert.equal(counter.blocked('2', 1000), false);
  assert.equal(counter.blocked('1', 1000), true);
  assert.equal(counter.hit('1', 1500), 0);
});
