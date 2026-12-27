import Link from "next/link";

/** Top of a player's pages: who it is, and their film and shot chart one tap apart. */
export default function PlayerHead({ jersey, name, season, on, film = true, chart = true, note }: {
  jersey: string; name: string; season: string; on: "film" | "chart"; film?: boolean; chart?: boolean; note?: string;
}) {
  const j = encodeURIComponent(jersey);
  const tabs = [...(film ? [["film", "Baskets", `/playlists/players/${j}`]] : []), ...(chart ? [["chart", "Shot chart", `/shots/players/${j}?season=${season}`]] : [])];
  const back = on === "film" ? "/playlists" : `/shots?season=${season}`;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Link href={back} aria-label={on === "film" ? "Back to playlists" : "Back to shot charts"} className="text-2xl leading-none text-white/50 hover:text-accent">‹</Link>
      <span className="text-2xl font-bold text-accent tabular-nums">#{jersey}</span>
      <h1 className="text-2xl font-bold">{name}</h1>
      {note && <span className="muted">{note}</span>}
      {tabs.length > 1 && (
        <nav aria-label="Player pages" className="flex rounded-lg bg-panel p-0.5 text-sm sm:ml-auto">
          {tabs.map(([k, label, href]) => <Link key={k} href={href} aria-current={k === on ? "page" : undefined} className={`seg py-1 ${k === on ? "seg-on" : ""}`}>{label}</Link>)}
        </nav>
      )}
    </div>
  );
}
