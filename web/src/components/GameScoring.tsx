"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { assistText } from "@/lib/assists";
import type { Basket } from "@/lib/baskets";
import { oncePerFoul, withFoul } from "@/lib/fouls";
import { scoreLine } from "@/lib/scoring";
import Watch, { canWatch } from "./Watch";

/** One scouted game's scoring, start to finish, on a page of its own: opens on the scouted team, and closes back to where it came from. */
export default function GameScoring({ baskets, tags, names, back }: {
  /** Both teams' baskets from the game. */ baskets: Basket[]; tags: Record<string, string[]>; names: { us: string; opp: string }; back: string;
}) {
  const router = useRouter();
  const { clips, scoring } = useMemo(() => {
    const at = (e: Basket) => e.t_event_s ?? e.t_start_s;
    const { clips: once, fouled } = oncePerFoul([...baskets].sort((a, b) => at(a) - at(b)), (e) => e);
    return {
      clips: once.filter(canWatch).map((e) => ({ event: e, who: e.extra?.scorer_label || names[e.side ?? "opp"], tags: withFoul(tags[e.id] ?? [], fouled.has(e.id)), detail: assistText(e) })),
      scoring: { line: scoreLine(baskets), names, side: "opp" as const },
    };
  }, [baskets, tags, names]);
  return <Watch clips={clips} scoring={scoring} onClose={() => router.push(back)} />;
}
