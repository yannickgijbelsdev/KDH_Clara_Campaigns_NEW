import { format, parseISO } from "date-fns";

/* Shared look for every chart in Clara Campaigns: one palette, one tooltip, one legend. */

export const SERIES = {
  sent: { label: "Sent", color: "#7380b6" },
  opened: { label: "Opened", color: "#10b981" },
  clicked: { label: "Clicked", color: "#f59e0b" },
  added: { label: "New subscribers", color: "#7380b6" },
  unsubscribed: { label: "Unsubscribed", color: "#f43f5e" },
};

export const AXIS_TICK = { fontSize: 11, fill: "#8b95a7" };
export const GRID = "rgba(127,137,160,.16)";

export const shortDate = (d) => {
  try { return format(parseISO(d), "d MMM"); } catch { return d; }
};

/** Soft vertical gradient for an area or bar, referenced as url(#id). */
export function Gradient({ id, color, from = 0.32, to = 0 }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor={color} stopOpacity={from} />
      <stop offset="100%" stopColor={color} stopOpacity={to} />
    </linearGradient>
  );
}

/** Tooltip card in Clara's style: date on top, one row per series with its colour dot. */
export function ChartTooltip({ active, payload, label, labelFormatter = shortDate, unit = "" }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => p.value != null && !p.hide);
  return (
    <div className="rounded-2xl px-3.5 py-3 min-w-[160px] bg-[var(--clara-surface)] text-[var(--clara-text)]"
      style={{ boxShadow: "var(--clara-pop-shadow)" }}>
      {label != null && <div className="text-[11px] font-medium text-[var(--clara-muted)] mb-1.5">{labelFormatter(label)}</div>}
      <div className="space-y-1">
        {rows.map((p) => (
          <div key={p.dataKey} className="flex items-center gap-2 text-[13px]">
            <span className="h-2 w-2 rounded-full shrink-0" style={{ background: p.color || p.payload?.color }} />
            <span className="flex-1 text-[var(--clara-soft-text)]">{p.name}</span>
            <span className="font-semibold tabular-nums">{Math.abs(p.value).toLocaleString("en-GB")}{unit}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Legend chips that double as toggles. `hidden` is a Set of series keys. */
export function LegendChips({ keys, totals = {}, hidden, onToggle, meta = SERIES }) {
  return (
    <div className="flex flex-wrap gap-2">
      {keys.map((k) => {
        const off = hidden?.has(k);
        const m = meta[k];
        return (
          <button key={k} type="button" onClick={() => onToggle?.(k)} aria-pressed={!off} data-testid={`legend-${k}`}
            className={`group inline-flex items-center gap-2 h-9 pl-2.5 pr-3.5 rounded-full text-[13px] transition-all ${off ? "opacity-45" : ""} bg-[var(--clara-raised)] hover:opacity-90`}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: m.color }} />
            <span className="text-[var(--clara-soft-text)]">{m.label}</span>
            {totals[k] != null && <span className="font-semibold tabular-nums text-[var(--clara-text)]">{Number(totals[k]).toLocaleString("en-GB")}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Tiny trend line for KPI cards. */
export function Sparkline({ values = [], color = "#7380b6", height = 36 }) {
  if (!values.length || values.every((v) => !v)) return <div style={{ height }} />;
  const w = 120;
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const pts = values.map((v, i) => [i * step, height - 3 - (v / max) * (height - 6)]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const id = `spark-${color.replace("#", "")}`;
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w},${height} L0,${height} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Ring that fills to a percentage, with the value in the middle. */
export function RateRing({ value = 0, color = "#10b981", size = 76, label }) {
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--clara-raised)" strokeWidth="8" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} style={{ transition: "stroke-dashoffset .9s cubic-bezier(.2,.8,.2,1)" }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-[15px] font-bold tabular-nums text-[var(--clara-text)]">{Math.round(v)}%</span>
        {label && <span className="mt-0.5 text-[10px] text-[var(--clara-muted)]">{label}</span>}
      </div>
    </div>
  );
}
