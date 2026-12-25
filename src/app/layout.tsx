import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Copyright } from "@/components/Copyright";
import { SeparateAbout } from "@/components/SeparateAbout";
import { ClearMyData } from "@/components/license/Housekeeping";
import { site } from "@/config/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: `${site.name}: fix broken data files in your browser`, template: `%s | ${site.name}` },
  description: site.promise,
  applicationName: site.name,
  referrer: "no-referrer",
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f7f3" },
    { media: "(prefers-color-scheme: dark)", color: "#101713" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col">
        <SeparateAbout />
        <a href="#main" className="btn btn-main sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2">
          Skip to content
        </a>
        <header className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-4 sm:px-6">
          <Link href="/" className="inline-flex min-h-8 items-center gap-2.5 text-xl font-bold text-ink no-underline">
            {/* Decorative: the name beside it already says what this link is. */}
            {/* eslint-disable-next-line @next/next/no-img-element -- next/image adds inline styles, which the security policy blocks. */}
            <img src="/logo-header.png" alt="" width={45} height={36} />
            {site.name}
          </Link>
          <nav aria-label="Main" className="flex flex-wrap gap-x-6">
            <Link href="/#tools" className="inline-flex min-h-8 items-center">All tools</Link>
            <Link href="/recipes" className="inline-flex min-h-8 items-center">Recipes</Link>
            <Link href="/blog" className="inline-flex min-h-8 items-center">Blog</Link>
            <Link href="/pricing" className="inline-flex min-h-8 items-center">Pricing</Link>
            <Link href="/privacy" className="inline-flex min-h-8 items-center">Privacy</Link>
            <Link href="/about" className="inline-flex min-h-8 items-center">About</Link>
          </nav>
        </header>
        <main id="main" className="mx-auto w-full max-w-5xl grow px-4 pt-6 pb-20 sm:px-6">
          {children}
        </main>
        <footer className="border-t border-rule">
          <div className="mx-auto flex max-w-5xl flex-wrap justify-between gap-x-8 gap-y-2 px-4 py-6 text-quiet sm:px-6">
            <div>
              <p>{site.promise}</p>
              <Copyright />
            </div>
            <ClearMyData />
          </div>
        </footer>
      </body>
    </html>
  );
}
