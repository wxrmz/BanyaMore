import type { ClientPost } from '@/lib/clientContent';

const TYPE_LABELS: Record<ClientPost['type'], string> = { event: 'Мероприятие', news: 'Новость', offer: 'Предложение' };
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

const formatLocal = (value: string) => {
  const [date, time] = value.split('T');
  const [, month, day] = date.split('-').map(Number);
  return { date: `${day} ${MONTHS[month - 1]}`, time };
};

export function formatEventWhen(start?: string, end?: string) {
  if (!start) return '';
  const from = formatLocal(start);
  if (!end) return `${from.date}, ${from.time}`;
  const to = formatLocal(end);
  return from.date === to.date ? `${from.date}, ${from.time} – ${to.time}` : `${from.date}, ${from.time} – ${to.date}, ${to.time}`;
}

export default function ClientPostCard({ post }: { post: Pick<ClientPost, 'id' | 'type' | 'title' | 'body' | 'image' | 'eventStart' | 'eventEnd' | 'price' | 'conditions' | 'ctaUrl'> }) {
  const external = post.ctaUrl ? /^https?:\/\//i.test(post.ctaUrl) : false;
  const ctaUrl = post.ctaUrl && (external || /^\/app(?:[/?#]|$)/.test(post.ctaUrl)) ? post.ctaUrl : undefined;
  return (
    <article id={`post-${post.id}`} className="group scroll-mt-24 overflow-hidden rounded-2xl border border-[#d6a15f]/20 bg-[#120f0b] shadow-[0_24px_60px_rgba(0,0,0,0.35)]">
      {post.image ? (
        <img src={post.image} alt="" loading="lazy" decoding="async" className="aspect-[16/10] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]" />
      ) : null}
      <div className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-extrabold uppercase tracking-[0.16em] text-[#d6a15f]">
          <span>{TYPE_LABELS[post.type]}</span>
          {post.type === 'event' && post.eventStart ? <span className="text-[#b9aea0]">{formatEventWhen(post.eventStart, post.eventEnd)}</span> : null}
        </div>
        <h3 className="mt-3 break-words font-serif text-2xl font-semibold leading-tight text-[#f4eee4]">{post.title}</h3>
        <p className="mt-3 whitespace-pre-line break-words text-base leading-7 text-[#d8cfc2]">{post.body}</p>
        {post.price || post.conditions ? (
          <dl className="mt-4 grid gap-2 border-t border-[#d6a15f]/15 pt-4 text-sm">
            {post.price ? (
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-bold text-[#b9aea0]">Стоимость:</dt>
                <dd className="font-extrabold text-[#f4eee4]">{post.price}</dd>
              </div>
            ) : null}
            {post.conditions ? (
              <div>
                <dt className="font-bold text-[#b9aea0]">Условия участия:</dt>
                <dd className="mt-1 whitespace-pre-line break-words text-[#d8cfc2]">{post.conditions}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {ctaUrl ? (
          <a
            href={ctaUrl}
            {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
            className="mt-5 inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#d6a15f] px-6 text-[15px] font-extrabold text-[#16110c] transition duration-300 hover:bg-[#e5b374] active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f3d09b]"
          >
            {post.type === 'event' ? 'Записаться' : 'Подробнее'}
          </a>
        ) : null}
      </div>
    </article>
  );
}
