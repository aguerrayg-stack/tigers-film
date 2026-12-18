/** War Room mark: a court circle with crosshair ticks, in tiger orange. */
export function LogoMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#ff8a1f" />
      <circle cx="16" cy="16" r="8.5" fill="none" stroke="#070b14" strokeWidth="2.4" />
      <circle cx="16" cy="16" r="2.4" fill="#070b14" />
      <path d="M16 3.5v6M16 22.5v6M3.5 16h6M22.5 16h6" stroke="#070b14" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark({ size = "text-base" }: { size?: string }) {
  return (
    <span className={`flex items-center gap-2 font-extrabold tracking-tight ${size}`}>
      <LogoMark />
      <span>WAR <span className="text-accent">ROOM</span></span>
    </span>
  );
}
