/* Clara chevron mark, as in the Clara design. */
export function ClaraMark({ size = 20, color = "#7380B6", className = "" }) {
  return (
    <svg width={Math.round(size * 0.7)} height={size} viewBox="0 0 350 481" fill="none" stroke={color}
      strokeWidth="58" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M300 40L60 240.5L300 441" />
    </svg>
  );
}

/* Mark + divider + product name. */
export function Wordmark({ product = "Campaigns", size = 20, className = "" }) {
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <ClaraMark size={size} />
      <span className="w-px bg-[var(--clara-line-strong)]" style={{ height: size }} />
      <span className="font-display font-bold tracking-[-0.02em] text-[var(--clara-text)] whitespace-nowrap" style={{ fontSize: size }}>
        Clara{product && <span className="font-medium text-[var(--clara-muted)]"> {product}</span>}
      </span>
    </span>
  );
}

export function Logo({ className = "" }) {
  return (
    <span className={`inline-flex h-7 w-7 items-center justify-center ${className}`}>
      <ClaraMark size={20} />
    </span>
  );
}
