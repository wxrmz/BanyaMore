import PublicAnalytics from '@/components/landing/PublicAnalytics';
import Link from 'next/link';
import ClientNotifySettings from '@/components/client/ClientNotifySettings';
import ClientHero from '@/components/client/ClientHero';
import ClientPostCard from '@/components/client/ClientPostCard';
import Reveal from '@/components/client/Reveal';
import BathHouseMark from '@/components/landing/BathHouseMark';
import Baths from '@/components/landing/Baths';
import BookingCalendar from '@/components/landing/BookingCalendar';
import Preloader from '@/components/landing/Preloader';
import { listVisiblePosts, type ClientPost } from '@/lib/clientContent';

export const dynamic = 'force-dynamic';

const SECTIONS: Array<{ type: ClientPost['type']; id: string; eyebrow: string; title: string }> = [
  { type: 'event', id: 'events', eyebrow: 'Афиша', title: 'Мероприятия' },
  { type: 'offer', id: 'offers', eyebrow: 'Для гостей', title: 'Специальные предложения' },
  { type: 'news', id: 'news', eyebrow: 'Что нового', title: 'Новости' },
];

export default async function ClientAppPage() {
  const posts = await listVisiblePosts();
  const sections = SECTIONS.map((section) => ({ ...section, posts: posts.filter((post) => post.type === section.type) })).filter((section) => section.posts.length);

  return (
    <main className="min-h-screen text-[#f4eee4]" style={{ background: '#080706', colorScheme: 'dark' }}>
      <link rel="preload" as="image" href="/images/hero-mobile.avif" type="image/avif" fetchPriority="high" />
      <PublicAnalytics />
      <Preloader />
      <header className="sticky top-0 z-40 border-b border-[#d6a15f]/10 bg-[#080706]/85 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-5 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
          <Link href="/" className="flex min-h-[44px] items-center gap-3" aria-label="Баня Море — на сайт">
            <span className="app-brand-mark h-12 w-12 shrink-0"><BathHouseMark /></span>
            <span className="font-serif text-xl font-semibold tracking-wide">Баня Море</span>
          </Link>
          <a href="#notify" className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#d6a15f]/40 px-4 text-sm font-bold text-[#f4eee4] transition duration-300 hover:border-[#d6a15f] hover:bg-[#d6a15f]/10 active:scale-[0.97]">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-[#d6a15f] stroke-2"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
            Уведомления
          </a>
        </div>
      </header>

      <div className="mx-auto w-full max-w-3xl px-5">

        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-12">
          <ClientHero />

        </div>
      </div>

      <div className="mt-12">
        <Baths />
        <BookingCalendar />
      </div>

      <div className="mx-auto w-full max-w-3xl px-5 pb-16">
        <div className="mt-12 grid grid-cols-[minmax(0,1fr)] gap-12">

          {sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-20" aria-labelledby={`${section.id}-title`}>
              <Reveal>
                <p className="text-[12px] font-extrabold uppercase tracking-[0.2em] text-[#d6a15f]">{section.eyebrow}</p>
                <h2 id={`${section.id}-title`} className="mt-2 font-serif text-3xl font-semibold sm:text-4xl">{section.title}</h2>
              </Reveal>
              <div className="mt-5 grid gap-4">
                {section.posts.map((post, index) => (
                  <Reveal key={post.id} delay={Math.min(index, 3) * 0.08}>
                    <ClientPostCard post={post} />
                  </Reveal>
                ))}
              </div>
            </section>
          ))}

          <ClientNotifySettings />

        </div>
      </div>
    </main>
  );
}
