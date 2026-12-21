import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Задачи | Баня Море',
  manifest: '/worker.webmanifest',
  appleWebApp: { capable: true, title: 'БМ Работа', statusBarStyle: 'black-translucent' },
  icons: { apple: '/icon-192.png' },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export default function WorkerLayout({ children }: { children: React.ReactNode }) {
  return children;
}
