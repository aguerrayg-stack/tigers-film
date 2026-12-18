"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { LogoMark } from "@/components/Logo";

export default function LoginPage() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const supabase = createClient();
    const { data, error } = mode === "in"
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}/` } });
    setBusy(false);
    if (error) return setMsg(error.message);
    if (mode === "up" && !data.session) return setMsg("Check your email to confirm, then sign in.");
    // Full page load: the router may hold a pre-sign-in redirect for "/".
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  }

  return (
    <div className="mx-auto mt-10 max-w-sm">
      <div className="mb-6 flex flex-col items-center text-center">
        <LogoMark className="mb-3 h-14 w-14 drop-shadow-[0_8px_24px_rgba(255,138,31,0.35)]" />
        <p className="text-3xl font-extrabold tracking-tight">WAR <span className="text-accent">ROOM</span></p>
        <p className="muted mt-1">Film, stats and shot charts for the Mercedes Tigers</p>
      </div>
      <div className="card p-6">
        <h1 className="mb-4 text-xl font-bold">{mode === "in" ? "Sign in" : "Create account"}</h1>
        <form onSubmit={submit} className="space-y-3">
          <div><label className="label">Email</label><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><label className="label">Password</label><input className="input" type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <button className="btn w-full justify-center" disabled={busy}>{mode === "in" ? "Sign in" : "Create account"}</button>
        </form>
        {msg && <p className="mt-3 text-sm text-amber-300">{msg}</p>}
        <button className="mt-4 muted underline" onClick={() => setMode(mode === "in" ? "up" : "in")}>
          {mode === "in" ? "New coach? Create an account" : "Have an account? Sign in"}
        </button>
      </div>
    </div>
  );
}
