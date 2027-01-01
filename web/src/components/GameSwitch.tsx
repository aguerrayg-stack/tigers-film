import Link from "next/link";

/** Every game together, or one at a time. */
export default function GameSwitch({ at, options }: { /** The game showing, or null for every game. */ at: string | null; options: { id: string | null; label: string; href: string }[] }) {
  return (
    <nav aria-label="Which game" className="flex max-w-full flex-wrap gap-0.5 self-start rounded-lg bg-panel p-0.5 text-sm sm:w-fit">
      {options.map((o) => <Link key={o.id ?? "all"} href={o.href} aria-current={o.id === at ? "page" : undefined} className={`seg py-1 ${o.id === at ? "seg-on" : ""}`}>{o.label}</Link>)}
    </nav>
  );
}
