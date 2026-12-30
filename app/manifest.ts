import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'The Library',
    short_name: 'The Library',
    description:
      'A private reading room for large study PDFs with freehand or snap-to-text highlighting, dual precision erasers, typed notes, and structured shelves.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F4F1EA',
    theme_color: '#1B3A32',
    icons: [
      {
        src: '/pwa-192x192.png?v=2',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-512x512.png?v=2',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-maskable-512x512.png?v=2',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
