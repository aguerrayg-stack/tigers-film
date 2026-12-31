"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { TagRow } from "@/lib/playTags";
import { codeOf, newShareToken } from "@/lib/shareCode";

/** Coach: a link that opens this team's clips and the report shown to players without signing in. */
export default function ShareScout({ teamId, opponent, season, tallyTags, eventIds, inline = false }: {
  /** Always open, with no button of its own. */ inline?: boolean;
  teamId: string; opponent: string; season: string; /** The Tally's own tags on this team's baskets, and all of those baskets. */ tallyTags: TagRow[]; eventIds: string[];
}) {
  const [open, setOpen] = useState(inline);
  const [link, setLink] = useState<{ id: string; token: string } | null>(null);
  const [busy, setBusy] = useState(inline);
  const [msg, setMsg] = useState<string | null>(null);
  const url = link ? `${location.origin}/s/${codeOf(link.token)}` : "";
  const fail = (e: { message: string; code?: string }) =>
    setMsg(/share_links|schema cache/.test(e.message) ? "Sharing needs a one-time database step first: run the share links file in Supabase." : e.message);

  /** The link can't read the Tally, so leave it a fresh copy of the Tally's tags. */
  async function copyTallyTags() {
    const supabase = createClient();
    for (let i = 0; i < eventIds.length; i += 100) { // ids go in the address, which has a length limit
      const { error } = await supabase.from("event_tags").delete().eq("source", "tally").in("event_id", eventIds.slice(i, i + 100));
      if (error) return error;
    }
    return tallyTags.length ? (await supabase.from("event_tags").insert(tallyTags)).error : null;
  }
  const tagsFailed = (e: { message: string }) => setMsg(`The link works, but the Tiger Tally's play types may be missing from it: ${e.message}`);

  async function show() {
    setOpen(!open); setMsg(null);
    if (open || link) return;
    setBusy(true);
    await load();
  }

  async function load() {
    const { data, error } = await createClient().from("share_links").select("id, token").eq("team_id", teamId).eq("opponent", opponent).eq("season", season)
      .is("revoked_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const tagError = data && !error ? await copyTallyTags() : null;
    setBusy(false);
    if (error) return fail(error);
    setLink(data);
    if (tagError) tagsFailed(tagError);
  }

  // Opened as its own page: look for a link once.
  useEffect(() => { if (inline) void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function make() {
    setBusy(true); setMsg(null);
    const token = newShareToken();
    const { data, error } = await createClient().from("share_links").insert({ team_id: teamId, opponent, season, token }).select("id, token").single();
    const tagError = error ? null : await copyTallyTags();
    setBusy(false);
    if (error) return fail(error);
    setLink(data);
    if (tagError) tagsFailed(tagError);
  }

  async function turnOff() {
    setBusy(true); setMsg(null);
    // Every link to this team, in case two were made at once.
    const { error } = await createClient().from("share_links").update({ revoked_at: new Date().toISOString() })
      .eq("team_id", teamId).eq("opponent", opponent).eq("season", season).is("revoked_at", null);
    setBusy(false);
    if (error) return fail(error);
    setLink(null); setMsg("The link is off. Nobody can open it now.");
  }

  async function copy() {
    try { await navigator.clipboard.writeText(url); setMsg("Copied. Paste it in your group text."); }
    catch { setMsg("Couldn't copy it. Select the link and copy it yourself."); }
  }

  return (
    <>
      {!inline && <button type="button" className="btn-ghost py-1.5" aria-expanded={open} onClick={show}>Share with players</button>}
      {open && (
        <div className="order-last basis-full rounded-2xl bg-panel p-4">
          <p className="font-semibold">Players&apos; link</p>
          <p className="mt-0.5 muted">Anyone with this link can watch {opponent}&apos;s clips and read the report you show to players, with no login. Everything else stays private.</p>
          {link ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <input readOnly value={url} aria-label="Players' link" className="input min-w-0 flex-1 basis-64" onFocus={(e) => e.target.select()} />
              <button type="button" className="btn" onClick={copy}>Copy link</button>
              {codeOf(link.token) === link.token && <button type="button" className="btn-ghost" disabled={busy} onClick={make} title="The long link keeps working too">Make it shorter</button>}
              <button type="button" className="btn-ghost" disabled={busy} onClick={turnOff}>Turn off</button>
            </div>
          ) : <button type="button" className="btn mt-3" disabled={busy} onClick={make}>{busy ? "One moment…" : "Make the link"}</button>}
          {msg && <p role="status" className="mt-2 text-sm text-amber-200">{msg}</p>}
        </div>
      )}
    </>
  );
}
