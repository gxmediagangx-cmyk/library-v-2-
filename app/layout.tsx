import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { FirebaseProvider } from '@/components/FirebaseProvider';
import { FontLoader } from '@/components/FontLoader';
import { OfflineIndicator } from '@/components/OfflineIndicator';
import { PWARegister } from '@/components/PWARegister';

export const viewport: Viewport = {
  themeColor: '#1F3F36',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'The Library',
  description:
    'A calm, private reading room for annotating large study PDFs, organizing subjects, units, and lessons, and preserving your notes effortlessly.',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'The Library',
  },
  icons: {
    icon: [
      { url: '/favicon.ico?v=2', sizes: 'any' },
      { url: '/pwa-192x192.png?v=2', sizes: '192x192', type: 'image/png' },
      { url: '/pwa-512x512.png?v=2', sizes: '512x512', type: 'image/png' },
      { url: '/icon.svg?v=2', type: 'image/svg+xml' },
    ],
    shortcut: '/favicon.ico?v=2',
    apple: '/apple-touch-icon.png?v=2',
  },
  openGraph: {
    title: 'The Library',
    description:
      'A calm, private reading room for annotating large study PDFs, organizing subjects, units, and lessons, and preserving your notes effortlessly.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'The Library',
    description:
      'A calm, private reading room for annotating large study PDFs, organizing subjects, units, and lessons, and preserving your notes effortlessly.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var s=localStorage.getItem('the_library_theme');var m=typeof window.matchMedia==='function'&&window.matchMedia('(prefers-color-scheme: dark)').matches;var d=s==='dark'||(s!=='light'&&m);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`,
          }}
        />
      </head>
      <body
        suppressHydrationWarning
        className="font-sans bg-[#F5F2EB] text-[#262320] antialiased dark:bg-[#131210] dark:text-[#F2EFE7]"
      >
        <ErrorBoundary>
          <FirebaseProvider>
            {children}
            <OfflineIndicator />
            <FontLoader />
            <PWARegister />
          </FirebaseProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
