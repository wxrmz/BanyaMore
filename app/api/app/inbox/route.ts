import { appJson, guardPublic, readBody } from '@/lib/clientApi';
import { editWatch } from '@/lib/clientAlerts';
import { getSubscriber, SubscriberInputError, type Subscriber } from '@/lib/clientSubscribers';

const device = (request: Request) => getSubscriber(request.headers.get('x-subscriber-id') ?? '');
const response = (s: Subscriber | null) => s
  ? appJson({ ok: true, messages: s.inbox ?? [], watches: s.watches ?? [] })
  : appJson({ ok: false, message: 'Подключите уведомления на этом устройстве.' }, 404);

export async function GET(request: Request) {
  return guardPublic(request) ?? response(await device(request));
}

export async function POST(request: Request) {
  const blocked = guardPublic(request, { mutating: true });
  if (blocked) return blocked;
  const subscriber = await device(request);
  if (!subscriber) return response(null);
  const parsed = await readBody(request);
  if ('response' in parsed) return parsed.response;
  try {
    return response(await editWatch(subscriber, parsed.body));
  } catch (error) {
    return error instanceof SubscriberInputError ? appJson({ ok: false, message: error.message }, 400)
      : appJson({ ok: false, message: 'Не удалось проверить расписание. Попробуйте позже.' }, 503);
  }
}
