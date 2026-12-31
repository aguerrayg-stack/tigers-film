import Link from "next/link";
import type { MenuItem, Tool } from "@/lib/scoutRoom";

/** A scouted team's tools in one row, for its film and playlist pages. */
export default function ScoutTabs({ items, at }: { items: MenuItem[]; at?: Tool }) {
  return <TabStrip label="Scouting tools" items={items.map((i) => ({ ...i, on: i.key === at }))} />;
}

/** Slanted tabs. They wrap on a phone, so none of them hides. */
export function TabStrip({ label, items }: { label: string; items: { label: string; href: string; on: boolean; note?: string }[] }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-x-1.5 gap-y-1.5 px-1">
      {items.map((i) => <Link key={i.href} href={i.href} title={i.note} aria-current={i.on ? "page" : undefined} className={`slab-tab ${i.on ? "slab-tab-on" : ""}`}>{i.label}</Link>)}
    </nav>
  );
}

/** Our own team's pages. */
export function TeamTabs({ at }: { at: "games" | "shots" | "roster" }) {
  return <TabStrip label="Our team" items={([["games", "Games"], ["shots", "Shot charts"], ["roster", "Roster"]] as const).map(([k, label]) => ({ label, href: `/${k}`, on: at === k }))} />;
}
