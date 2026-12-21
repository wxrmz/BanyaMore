import { isIP } from 'net';

const MAX_KEY_LENGTH = 128;

export const getClientIp = (request: Request) => {
  const realIp = request.headers.get('x-real-ip')?.trim();
  const forwardedFor = request.headers
    .get('x-forwarded-for')
    ?.split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .at(-1);

  return (realIp || forwardedFor || 'local').slice(0, MAX_KEY_LENGTH);
};

const IPV4_TAIL = /(\d{1,3}(?:\.\d{1,3}){3})$/;

export const rateLimitKeyForIp = (ip: string) => {
  const address = ip.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (isIP(address) !== 6) return ip;
  const ipv4 = address.match(IPV4_TAIL)?.[1];
  const [head, tail] = (ipv4 ? `${address.slice(0, -ipv4.length)}0:0` : address).split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const groups = tail === undefined
    ? headGroups
    : [...headGroups, ...Array<string>(8 - headGroups.length - tailGroups.length).fill('0'), ...tailGroups];
  const numbers = groups.map((group) => parseInt(group, 16));
  if (numbers.slice(0, 5).every((value) => value === 0) && numbers[5] === 0xffff) {
    return ipv4 ?? [numbers[6] >> 8, numbers[6] & 255, numbers[7] >> 8, numbers[7] & 255].join('.');
  }
  return `${numbers.slice(0, 4).map((value) => value.toString(16)).join(':')}::/64`;
};

export const getClientRateLimitKey = (request: Request) => rateLimitKeyForIp(getClientIp(request));
