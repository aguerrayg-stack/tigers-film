"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { codeOf, newShareToken } from "@/lib/shareCode";

/** Coach: a link that opens this team's clips and the players' page of the report without signing in. */
export default function ShareScout({ teamId, opponent, season }: { teamId: string; opponent: string; season: string }) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<{ id: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const url = link ? `${location.origin}/s/${codeOf(link.token)}` : "";
  const fail = (e: { message: string; code?: string }) =>
    setMsg(/share_links|schema cache/.test(e.message) ? "Sharing needs a one-time database step first: run the share links file in Supabase." : e.message);

  async function show() {
    setOpen(!open); setMsg(null);
    if (open || link) return;
    setBusy(true);
    const { data, error } = await createClient().from("share_links").select("id, token").eq("team_id", teamId).eq("opponent", opponent).eq("season", season)
      .is("revoked_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    setBusy(false);
    if (error) return fail(error);
    setLink(data);
  }

  async function make() {
    setBusy(true); setMsg(null);
    const token = newShareToken();
    const { data, error } = await createClient().from("share_links").insert({ team_id: teamId, opponent, season, token }).select("id, token").single();
    setBusy(false);
    if (error) return fail(error);
    setLink(data);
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
      <button type="button" className="btn-ghost py-1.5" aria-expanded={open} onClick={show}>Share with players</button>
      {open && (
        <div className="order-last basis-full rounded-2xl bg-panel p-4">
          <p className="font-semibold">Players&apos; link</p>
          <p className="mt-0.5 muted">Anyone with this link can watch {opponent}&apos;s clips and read the players&apos; page, with no login. The full report and everything else stay private.</p>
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
