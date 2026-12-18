"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Games", match: (p: string) => p === "/" || p.startsWith("/games") },
  { href: "/shots", label: "Shot charts", match: (p: string) => p.startsWith("/shots") },
  { href: "/playlists", label: "Playlists", match: (p: string) => p.startsWith("/playlists") },
  { href: "/roster", label: "Roster", match: (p: string) => p.startsWith("/roster") },
  { href: "/import", label: "Import", match: (p: string) => p.startsWith("/import") },
];

export default function NavLinks() {
  const path = usePathname();
  return (
    <div className="order-last -mx-1 flex w-full min-w-0 items-center gap-1 overflow-x-auto px-1 md:order-none md:w-auto">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={`nav-link ${l.match(path) ? "nav-link-active" : ""}`}
          aria-current={l.match(path) ? "page" : undefined}>
          {l.label}
        </Link>
      ))}
    </div>
  );
}
