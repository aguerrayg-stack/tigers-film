import Link from "next/link";
import type { PlayerBaskets, ScoutedTeam } from "@/lib/baskets";

/** Top of a scouted team's pages: whose they are, and the report, the whole team and each player one tap apart. */
export default function ScoutHead({ team, at, links, back, children }: {
  team: ScoutedTeam; at: "report" | "stats" | "all" | "other" | "scoring" | PlayerBaskets;
  links: { report: string | null; stats?: string; /** A game's scoring from start to finish. */ scoring?: string | null; all: string; /** The other team's baskets, where there are any. */ other?: { href: string; label: string } | null; player: (jersey: string) => string }; back: { href: string; label: string }; children?: React.ReactNode;
}) {
  const p = typeof at === "string" ? null : at;
  const seg = (on: boolean) => ({ className: `seg shrink-0 py-1 ${on ? "seg-on" : ""}`, "aria-current": on ? ("page" as const) : undefined });
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Link href={back.href} aria-label={back.label} className="-my-2 -ml-2 px-2 py-2 text-2xl leading-none text-white/50 hover:text-accent">‹</Link>
      <h1 className="text-2xl font-bold">{team.name} {p && <span className="text-accent">#{p.jersey}{p.name && ` ${p.name}`}</span>}</h1>
      {children}
      <nav aria-label="Report and players" className="flex max-w-full overflow-x-auto rounded-lg bg-panel p-0.5 text-sm sm:ml-auto">
        {links.report && <Link href={links.report} {...seg(at === "report")}>Report</Link>}
        {links.stats && <Link href={links.stats} {...seg(at === "stats")}>Stats</Link>}
        <Link href={links.all} {...seg(at === "all")}>Everyone</Link>
        {links.scoring && <Link href={links.scoring} {...seg(at === "scoring")}>Scoring progression</Link>}
        {links.other && <Link href={links.other.href} {...seg(at === "other")}>{links.other.label}</Link>}
        {[...team.players].sort((a, b) => Number(a.jersey) - Number(b.jersey)).map((x) => <Link key={x.jersey} href={links.player(x.jersey)} title={x.name || undefined} {...seg(x === p)}>#{x.jersey}</Link>)}
      </nav>
    </div>
  );
}
