"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { REPORT_BUCKET, reportKind, showsFull, type ReportKind, type ScoutReports } from "@/lib/scoutReports";

const LABEL: Record<ReportKind, string> = { coaches: "Full report", players: "Players' page" };

/** A scouted team's report, readable on the page. A coach adds or replaces the PDFs here. */
export default function ScoutReport({ folder, reports, isCoach, url }: { folder: string; reports: ScoutReports; isCoach: boolean; /** Ready link to the only report, on a page without a sign-in. */ url?: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pick, setPick] = useState<ReportKind>("coaches");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // A copy of the full report isn't a second one to read.
  const full = !!reports.coaches && showsFull(reports);
  const have = (["coaches", "players"] as const).filter((k) => reports[k] && !(full && k === "players"));
  const kind = reports[pick] ? pick : have[0];
  const cur = kind && reports[kind];
  /** Is the report on the screen the one players get? */
  const seen = full || kind === "players";

  const newCopy = () => `${folder}/players-full-${Date.now()}.pdf`;

  async function show() {
    setBusy(true); setMsg(null);
    const { error } = await createClient().storage.from(REPORT_BUCKET).copy(reports.coaches!.path, newCopy());
    setBusy(false);
    if (error) return setMsg(`Couldn't show it to players: ${error.message}`);
    router.refresh();
  }

  async function hide() {
    setBusy(true); setMsg(null);
    const { data, error } = await createClient().storage.from(REPORT_BUCKET).remove([reports.players!.path]);
    setBusy(false);
    if (error || !data?.length) return setMsg(`Players can still see it: ${error?.message ?? "the copy wasn't removed"}`);
    router.refresh();
  }

  async function add(files: File[]) {
    if (files.some((f) => f.type !== "application/pdf" && !/\.pdf$/i.test(f.name))) return setMsg("Reports have to be PDF files.");
    const kinds = files.map((f) => reportKind(f.name));
    if (new Set(kinds).size < kinds.length) return setMsg("Pick one full report, and one players' page with \"Players\" in its file name.");
    setBusy(true); setMsg(null);
    const store = createClient().storage.from(REPORT_BUCKET);
    for (const [i, f] of files.entries()) {
      const { error } = await store.upload(`${folder}/${kinds[i]}-${Date.now()}.pdf`, f, { contentType: "application/pdf" });
      if (error) { setMsg(`Couldn't add ${f.name}: ${error.message}`); break; }
      // The new one is in, so the one it replaces can go.
      const old = reports[kinds[i]];
      if (old) await store.remove([old.path]);
      // Players who see the full report get the new one too, unless this upload has a page of their own.
      if (kinds[i] === "coaches" && full && !kinds.includes("players")) {
        const { error: e } = await store.upload(newCopy(), f, { contentType: "application/pdf" });
        if (e) { setMsg(`Players still see the old report: ${e.message}`); break; }
        await store.remove([reports.players!.path]);
      }
    }
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {have.length > 1 && (
          <div role="group" aria-label="Which report" className="flex rounded-lg bg-panel p-0.5 text-sm">
            {have.map((k) => <button key={k} type="button" aria-pressed={k === kind} onClick={() => setPick(k)} className={`seg py-1 ${k === kind ? "seg-on" : ""}`}>{LABEL[k]}</button>)}
          </div>
        )}
        {cur?.added && <p className="muted">Added {new Date(cur.added).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</p>}
        <span className="ml-auto" />
        {isCoach && (
          <>
            <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden aria-label="Report PDFs"
              onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void add(f); }} />
            {cur && <button type="button" className="btn-ghost" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Adding…" : "Replace"}</button>}
          </>
        )}
        {cur && (url ? <PrintLink url={url} /> : <OpenPdf path={cur.path} />)}
      </div>
      {isCoach && cur && (seen || !reports.players) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-panel px-4 py-3">
          <p className="min-w-0 flex-1 basis-64 text-sm">
            <b>{seen ? "Players can see this report." : "Players can't see this report."}</b>{" "}
            <span className="text-white/65">{seen ? `It's on their link${full ? ", game plan and all" : ""}.` : "Show them all of it, or add a PDF with \"Players\" in its file name to show that one instead."}</span>
          </p>
          <button type="button" className={seen ? "btn-ghost" : "btn"} disabled={busy} onClick={seen ? hide : show}>{busy ? "One moment…" : seen ? "Hide from players" : "Show to players"}</button>
        </div>
      )}
      {msg && <p role="alert" className="text-sm text-amber-200">{msg}</p>}
      {cur ? <Pages key={cur.path} path={cur.path} url={url} /> : (
        <div className="rounded-2xl bg-panel px-5 py-10 text-center">
          <p className="font-semibold">No scouting report yet</p>
          {isCoach && (
            <>
              <p className="mx-auto mt-1 max-w-md muted">Add the PDF and it opens right here. You can pick the full report and the players&apos; page together.</p>
              <button type="button" className="btn mt-4" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Adding…" : "Add report"}</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The PDF by itself in a new tab, for printing. */
const PrintLink = ({ url }: { url: string }) => <a href={url} target="_blank" rel="noreferrer" className="btn">Open to print</a>;

function OpenPdf({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    createClient().storage.from(REPORT_BUCKET).createSignedUrl(path, 4 * 60 * 60).then(({ data }) => { if (!gone) setUrl(data?.signedUrl ?? null); });
    return () => { gone = true; };
  }, [path]);
  return url ? <PrintLink url={url} /> : null;
}

async function readPdf(path: string, url?: string) {
  if (url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.statusText);
    return res.blob();
  }
  const { data, error } = await createClient().storage.from(REPORT_BUCKET).download(path);
  if (error) throw error;
  return data;
}

/** Every page of the PDF drawn on the screen, because phones don't show a PDF inside a page. */
function Pages({ path, url }: { path: string; url?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let gone = false, stop = () => {};
    (async () => {
      const bytes = new Uint8Array(await (await readPdf(path, url)).arrayBuffer());
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      if (gone) return;
      const task = pdfjs.getDocument({ data: bytes });
      stop = () => void task.destroy();
      const doc = await task.promise;
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        if (gone || !box.current) return;
        // Twice the widest it shows, so small print stays sharp.
        const viewport = page.getViewport({ scale: 1792 / page.getViewport({ scale: 1 }).width });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width; canvas.height = viewport.height;
        canvas.className = "block h-auto w-full rounded-xl bg-white";
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `Page ${n} of ${doc.numPages}`);
        box.current.append(canvas);
        await page.render({ canvas, viewport }).promise;
        if (!gone) setState("ready");
      }
    })().catch(() => { if (!gone) setState("error"); });
    const el = box.current;
    return () => { gone = true; stop(); el?.replaceChildren(); };
  }, [path, url]);
  return (
    <>
      {state === "loading" && <p className="muted">Loading the report…</p>}
      {state === "error" && <p role="alert" className="text-sm text-amber-200">Couldn&apos;t show the report here. Try Open to print.</p>}
      <div ref={box} className="space-y-4" />
    </>
  );
}
