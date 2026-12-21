import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Баня Море',
    short_name: 'Баня Море',
    description: 'Свободные окна, события и уведомления бани на берегу моря',
    start_url: '/app',
    scope: '/',
    display: 'standalone',
    lang: 'ru',
    background_color: '#080706',
    theme_color: '#080706',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
