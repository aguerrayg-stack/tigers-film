import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import Link from "next/link";
import { getSession } from "@/lib/supabase/server";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Tigers Film",
  description: "Game film, Tiger Tally stats and clips for the Mercedes Tigers",
};
export const viewport: Viewport = { themeColor: "#0b1220" };

async function Nav() {
  const { user, team } = await getSession();
  return (
    <>
      {team && (
        <>
          <Link href="/" className="hover:text-accent">Games</Link>
          <Link href="/shots" className="hover:text-accent">Shot charts</Link>
          <Link href="/playlists" className="hover:text-accent">Playlists</Link>
          <Link href="/roster" className="hover:text-accent">Roster</Link>
          <Link href="/import" className="hover:text-accent">Import</Link>
        </>
      )}
      <span className="ml-auto muted">{team?.name}</span>
      {user && (
        <form action="/auth/signout" method="post">
          <button className="muted hover:text-white">Sign out</button>
        </form>
      )}
    </>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="border-b border-line">
          <nav className="mx-auto flex max-w-6xl items-center gap-5 px-4 py-3 text-sm">
            <Link href="/" className="font-bold text-accent">Tigers Film</Link>
            <Suspense><Nav /></Suspense>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
          <Suspense fallback={<p className="muted">Loading…</p>}>{children}</Suspense>
        </main>
      </body>
    </html>
  );
}
