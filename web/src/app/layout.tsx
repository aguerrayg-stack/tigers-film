import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import Link from "next/link";
import { getSession } from "@/lib/supabase/server";
import NavLinks, { AppOnly, TabBar } from "@/components/NavLinks";
import { Wordmark } from "@/components/Logo";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "War Room", template: "%s · War Room" },
  applicationName: "War Room",
  description: "War Room: game film, Tiger Tally stats, shot charts and clips for the Mercedes Tigers",
  appleWebApp: { title: "War Room", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#070b14" };

async function Nav() {
  const { user, team, role } = await getSession();
  return (
    <>
      {team && <NavLinks />}
      <span className="ml-auto" />
      {user && (
        <form action="/auth/signout" method="post" className="shrink-0">
          <button className="rounded-md px-2.5 py-1.5 text-white/60 transition hover:bg-white/5 hover:text-white">Sign out</button>
        </form>
      )}
      {team && role === "coach" && <Link href="/games/new" className="btn-ghost shrink-0 py-1.5 font-semibold">+ Add</Link>}
    </>
  );
}

async function PhoneTabs() {
  const { team } = await getSession();
  return team && <TabBar />;
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="sticky top-0 z-30 border-b border-line/80 bg-background/75 backdrop-blur-md">
          <div className="h-0.5 bg-gradient-to-r from-accent via-accent-2 to-transparent" />
          <nav className="shell mx-auto flex items-center gap-x-3 px-4 py-2.5 text-sm">
            <Suspense fallback={<Wordmark />}>
              <AppOnly onLink={<Wordmark />}>
                <Link href="/" className="mr-2 shrink-0" aria-label="War Room home"><Wordmark /></Link>
                <Suspense><Nav /></Suspense>
              </AppOnly>
            </Suspense>
          </nav>
        </header>
        <main className="shell mx-auto w-full flex-1 px-4 py-8">
          <Suspense fallback={<p className="muted">Loading…</p>}>{children}</Suspense>
        </main>
        <footer className="border-t border-line/60 pt-4 pb-20 text-center md:pb-4 text-xs text-white/35">
          War Room · Mercedes Tigers basketball
        </footer>
        {/* Outside the header, whose blur would trap a fixed bar inside it. */}
        <Suspense><AppOnly><PhoneTabs /></AppOnly></Suspense>
      </body>
    </html>
  );
}
