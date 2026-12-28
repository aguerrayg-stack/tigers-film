"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const Links = createContext<Record<string, string> | null>(null);

/** Film links made ahead of time, by clip path, for a page people open without signing in. */
export default function ClipLinks({ links, children }: { links: Record<string, string>; children: React.ReactNode }) {
  return <Links value={links}>{children}</Links>;
}
/** The links this page came with, or null where each clip asks for its own. */
export const useClipLinks = () => useContext(Links);

/** Links to several clips at once, by clip path: the page's own, or asked for in one go. */
export function useClipUrls(clipPaths: string[]) {
  const links = useClipLinks();
  const [asked, setAsked] = useState<Map<string, string> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const paths = [...new Set(clipPaths)].join("\n");
  useEffect(() => {
    if (links || !paths) return;
    let gone = false;
    createClient().storage.from("clips").createSignedUrls(paths.split("\n"), 4 * 60 * 60).then(({ data, error }) => {
      if (gone) return;
      if (error) return setErr(error.message);
      setAsked(new Map((data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : []))));
    });
    return () => { gone = true; };
  }, [links, paths]);
  const urls = useMemo(() => (links ? new Map(Object.entries(links)) : asked), [links, asked]);
  return { urls, err };
}
