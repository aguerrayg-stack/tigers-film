/** "4 Kai Fino", "#12 - J. Garza", "Garza, 12" or a tab-separated paste, one player per line. */
export function parseRoster(text: string) {
  const players = new Map<string, { jersey: string; name: string }>();
  const bad: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const first = /^#?\s*(\d{1,2})\b[\s.,:;-]*(.*)$/.exec(line);
    const last = first ? null : /^(.*?)[\s.,:;#-]+(\d{1,2})$/.exec(line);
    const jersey = first?.[1] ?? last?.[2];
    const name = (first?.[2] ?? last?.[1] ?? "").replace(/\s+/g, " ").trim();
    if (!jersey) { bad.push(line); continue; }
    players.set(jersey, { jersey, name: name || `#${jersey}` });
  }
  return { players: [...players.values()], bad };
}
