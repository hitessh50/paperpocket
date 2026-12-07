/** The app mark: an open book with a ribbon, same drawing as the installed icon. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={className} aria-hidden>
      <rect width="512" height="512" rx="128" fill="var(--accent)" />
      <g fill="none" stroke="var(--accent-ink)" strokeWidth="26" strokeLinecap="round" strokeLinejoin="round">
        <path d="M256 170 C 214 140 160 132 112 140 L 112 360 C 160 352 214 360 256 390 Z" />
        <path d="M256 170 C 298 140 352 132 400 140 L 400 360 C 352 352 298 360 256 390 Z" />
      </g>
      <path d="M330 142 L 330 238 L 352 218 L 374 238 L 374 138" fill="var(--accent-ink)" opacity="0.55" />
    </svg>
  );
}
