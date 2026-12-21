import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";

export const viewport: Viewport = {
  colorScheme: "dark light",
  themeColor: "#080706",
};

export const metadata: Metadata = {
  title: "Баня Море | Оздоровительный комплекс на берегу моря во Владивостоке",
  description:
    "Премиальный банный комплекс на берегу Японского моря: оздоровительный комплекс, приватный отдых, морской воздух и панорамные виды.",
  keywords: [
    "баня во Владивостоке",
    "оздоровительный комплекс",
    "баня у моря",
    "Баня Море",
    "отдых у моря",
  ],
  openGraph: {
    title: "Баня Море | Оздоровительный комплекс на берегу моря",
    description:
      "Пар на дровах, морской воздух и приватный отдых во Владивостоке.",
    type: "website",
    locale: "ru_RU",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Playfair+Display:wght@600;700&display=swap"
        />
      </head>
      <body>
        <Script id="theme-boot" strategy="beforeInteractive">
          {`try{var theme=localStorage.getItem('banyamore-theme');document.documentElement.dataset.theme=theme==='light'&&!/^\\/app(\\/|$)/.test(location.pathname)?'light':'dark';}catch(e){document.documentElement.dataset.theme='dark';}`}
        </Script>
        <Script id="scroll-restoration" strategy="beforeInteractive">
          {`if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; window.scrollTo(0, 0);`}
        </Script>
        {children}
      </body>
    </html>
  );
}
