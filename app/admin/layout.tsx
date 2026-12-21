import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Админ-панель | Баня Море',
  manifest: '/admin.webmanifest',
  appleWebApp: { capable: true, title: 'БМ Админ', statusBarStyle: 'black-translucent' },
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
