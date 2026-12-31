"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/scouting", label: "Scout room", icon: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20", match: (p: string) => p.startsWith("/scouting") || p.startsWith("/playlists/scouting") },
  { href: "/games", label: "Our team", icon: "M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 20c0-8 14-8 14 0", match: (p: string) => /^\/(games|shots|roster)(\/|$)/.test(p) && p !== "/games/new" },
  { href: "/playlists", label: "Playlists", icon: "M4 6h16M4 12h9M4 18h9M16 11.5v7l5-3.5z", match: (p: string) => p.startsWith("/playlists") && !p.startsWith("/playlists/scouting") },
];

/** The app's menu, left off a scouting link: whoever opens one sees that page and nothing else. */
export function AppOnly({ children, onLink = null }: { children: React.ReactNode; onLink?: React.ReactNode }) {
  return usePathname().startsWith("/s/") ? onLink : children;
}

export default function NavLinks() {
  const path = usePathname();
  return (
    <div className="hidden items-center gap-1 md:flex">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={`nav-link ${l.match(path) ? "nav-link-active" : ""}`}
          aria-current={l.match(path) ? "page" : undefined}>
          {l.label}
        </Link>
      ))}
    </div>
  );
}

/** The same menu along the bottom of a phone, where a thumb reaches it. */
export function TabBar() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} aria-current={l.match(path) ? "page" : undefined}
          className={`flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] ${l.match(path) ? "font-semibold text-accent" : "text-white/60"}`}>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={l.icon} /></svg>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/** Always in reach, whatever page is open. Film of a scouted team is the usual kind to add, except from our own team's pages. */
export function AddButtons() {
  const ours = LINKS[1].match(usePathname());
  return (
    <span className="flex shrink-0 gap-2.5 sm:gap-4">
      <Link href="/import" className="btn-top">Import Tally</Link>
      <Link href={ours ? "/games/new" : "/games/new?kind=scouting"} className="btn-top">Add film</Link>
    </span>
  );
}
