import type { Metadata } from 'next';
import { Figtree, Newsreader } from 'next/font/google';
import Script from 'next/script';
import './globals.css';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import InteractionEngine from '@/components/InteractionEngine';
import SupportWidget from '@/components/SupportWidget';
import { THEME_INIT_SCRIPT } from '@/components/ThemeToggle';
import { SITE_URL } from '@/lib/site';

// Figtree carries the whole interface; Newsreader is used only for the hero
// headline, where the page reads like the top of a clinic record.
const figtree = Figtree({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-figtree',
  display: 'swap',
});

const newsreader = Newsreader({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-newsreader',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'PAWai: know how urgent it is, and bring your vet the whole story',
  description:
    "Answer a few guided questions about what you're seeing. PAWai gives you one of four urgency levels and a summary you can hand to your vet.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${figtree.variable} ${newsreader.variable}`} suppressHydrationWarning>
      <body>
        {/* Sets data-theme before paint so the page never flashes the wrong theme.
            beforeInteractive guarantees this runs ahead of hydration. */}
        <Script id="theme-init" strategy="beforeInteractive">{THEME_INIT_SCRIPT}</Script>
        <div className="site">
          <Header />
          {children}
          <Footer />
        </div>
        <InteractionEngine />
        <SupportWidget />
      </body>
    </html>
  );
}
