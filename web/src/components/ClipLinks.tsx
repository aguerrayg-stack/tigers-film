"use client";

import { createContext, useContext } from "react";

const Links = createContext<Record<string, string> | null>(null);

/** Film links made ahead of time, by clip path, for a page people open without signing in. */
export default function ClipLinks({ links, children }: { links: Record<string, string>; children: React.ReactNode }) {
  return <Links value={links}>{children}</Links>;
}
/** The links this page came with, or null where each clip asks for its own. */
export const useClipLinks = () => useContext(Links);
