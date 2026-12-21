import PublicAnalytics from '@/components/landing/PublicAnalytics';
import Script from 'next/script';
import Navbar from '@/components/landing/Navbar';
import Hero from '@/components/landing/Hero';
import About from '@/components/landing/About';
import Baths from '@/components/landing/Baths';
import BookingCalendar from '@/components/landing/BookingCalendar';
import Gallery from '@/components/landing/Gallery';
import Contacts from '@/components/landing/Contacts';
import Footer from '@/components/landing/Footer';
import ScrollToTopOnLoad from '@/components/landing/ScrollToTopOnLoad';
import Preloader from '@/components/landing/Preloader';

export default function Home() {
  return (
    <main className="site-page min-h-screen">
      {/* Фотография первого экрана начинает грузиться сразу с HTML. */}
      <link
        rel="preload"
        as="image"
        href="/images/hero-mobile.avif"
        type="image/avif"
        media="(max-width: 900px)"
        fetchPriority="high"
      />
      <link
        rel="preload"
        as="image"
        href="/images/hero-main.avif"
        type="image/avif"
        media="(min-width: 901px)"
        fetchPriority="high"
      />
      <PublicAnalytics />
      <Script id="roistat-counter" strategy="afterInteractive">{`
        (function(w,d){
          if(w.roistatProjectId)return;
          var id='9d2c306073f8b8968e6906c14b3f4ad5';
          var host='cloud.roistat.com';
          w.roistatProjectId=id;
          w.roistatHost=host;
          w.roistatPage=d.location.href;
          w.roistatReferrer=d.referrer;
          var path=/(?:^|;\\s*)roistat_visit=[^;]+/.test(d.cookie)?'/dist/module.js':
            '/api/site/1.0/'+id+'/init?referrer='+encodeURIComponent(d.location.href);
          var script=d.createElement('script');
          script.async=true;
          script.src='https://'+host+path;
          d.head.appendChild(script);
        })(window,document);
      `}</Script>
      <Preloader />
      <ScrollToTopOnLoad />
      <Navbar />
      <Hero />
      <About />
      <Baths />
      <BookingCalendar deferUntilNear />
      <Gallery />
      <Contacts />
      <Footer />
    </main>
  );
}
