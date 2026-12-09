import { useEffect, useState } from "react";

// Live "Sends in …" pill for a scheduled campaign, ticking every second.
export default function ScheduledCountdown({ at, className = "" }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const target = new Date(at).getTime();
  if (!at || isNaN(target)) return null;
  const diff = target - now;
  let label;
  if (diff <= 0) {
    label = "Sending soon…";
  } else {
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    const parts = d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
    label = `Sends in ${parts}`;
  }
  return (
    <span data-testid="schedule-countdown"
      title={new Date(at).toLocaleString()}
      className={`inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 rounded-full px-2.5 py-0.5 tabular-nums ${className}`}>
      {label}
    </span>
  );
}
