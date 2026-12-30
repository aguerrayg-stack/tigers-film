import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import Link from "next/link";
import { getSession } from "@/lib/supabase/server";
import NavLinks, { AddButtons, AppOnly, TabBar } from "@/components/NavLinks";
import { Wordmark } from "@/components/Logo";
import "./globals.css";

const barlow = Barlow({ variable: "--font-barlow", subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });
const condensed = Barlow_Condensed({ variable: "--font-condensed-face", subsets: ["latin"], weight: ["600", "700"] });
const display = Barlow_Condensed({ variable: "--font-display-face", subsets: ["latin"], weight: "800", style: "italic" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "War Room", template: "%s · War Room" },
  applicationName: "War Room",
  description: "War Room: game film, Tiger Tally stats, shot charts and clips for the Mercedes Tigers",
  appleWebApp: { title: "War Room", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#0b0b0d" };

async function Nav() {
  const { team, role } = await getSession();
  return (
    <>
      {team && <NavLinks />}
      <span className="ml-auto" />
      {team && role === "coach" && <AddButtons />}
    </>
  );
}

async function SignOut() {
  const { user } = await getSession();
  return user && (
    <form action="/auth/signout" method="post" className="mt-2"><button className="px-3 py-2 text-sm text-white/60 underline underline-offset-4 hover:text-white">Sign out</button></form>
  );
}

async function PhoneTabs() {
  const { team } = await getSession();
  return team && <TabBar />;
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${barlow.variable} ${condensed.variable} ${display.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="sticky top-0 z-30 site-head bg-background">
          <nav className="shell mx-auto flex items-center gap-x-3 px-4 py-3">
            <Suspense fallback={<Wordmark />}>
              <AppOnly onLink={<Wordmark />}>
                <Link href="/" className="mr-3 shrink-0" aria-label="War Room, open the scout room"><Wordmark /></Link>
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
          <Suspense><AppOnly><SignOut /></AppOnly></Suspense>
        </footer>
        {/* Outside the header, whose blur would trap a fixed bar inside it. */}
        <Suspense><AppOnly><PhoneTabs /></AppOnly></Suspense>
      </body>
    </html>
  );
}
