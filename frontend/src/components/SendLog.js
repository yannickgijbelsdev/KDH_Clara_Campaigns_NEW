import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2, X } from "lucide-react";
import api, { BG } from "@/lib/api";

/*
 * Live send log: which newsletter goes to which address, and when.
 * A spinner while an email is going out, a check once it's sent, a cross when it failed.
 * Polls while the newsletter is sending; stops once it's done.
 */

const time = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
};

function StatusIcon({ status }) {
  if (status === "sent") {
    return (
      <span className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0" title="Sent" aria-label="Sent">
        <Check className="w-3.5 h-3.5" strokeWidth={3} />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="w-6 h-6 rounded-full bg-red-500 text-white flex items-center justify-center shrink-0" title="Failed" aria-label="Failed">
        <X className="w-3.5 h-3.5" strokeWidth={3} />
      </span>
    );
  }
  return (
    <span className="w-6 h-6 rounded-full bg-[#7380b6]/15 text-[#7380b6] flex items-center justify-center shrink-0" title="Sending" aria-label="Sending">
      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={2.5} />
    </span>
  );
}

export default function SendLog({ campaignId, onFinished, compact = false }) {
  const [log, setLog] = useState(null);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const wasSending = useRef(false);
  const listRef = useRef(null);

  useEffect(() => {
    let alive = true;
    let timer = null;
    let first = true;
    const load = async () => {
      if (document.visibilityState !== "visible" && !first) { timer = setTimeout(load, 2000); return; }
      try {
        const { data } = await api.get(`/campaigns/${campaignId}/send-log`, { ...(first ? {} : BG), params: { page, status: filter || undefined } });
        first = false;
        if (!alive) return;
        setLog(data);
        const sending = data.campaign.status === "sending";
        if (sending) wasSending.current = true;
        else if (wasSending.current) { wasSending.current = false; onFinished && onFinished(data); }
        setBusy(false);
        // Only keep refreshing while it's going out (and you're on the first page, where new ones appear).
        if (sending && page === 1) timer = setTimeout(load, 1200);
      } catch {
        first = false;
        if (alive) timer = setTimeout(load, 5000);
      }
    };
    load();
    return () => { alive = false; clearTimeout(timer); };
  }, [campaignId, page, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (p) => { setBusy(true); setPage(p); listRef.current?.scrollTo({ top: 0 }); };
  const pick = (f) => { setBusy(true); setFilter(f); setPage(1); listRef.current?.scrollTo({ top: 0 }); };

  if (!log || (!log.total && log.campaign.status !== "sending")) return null;
  const sending = log.campaign.status === "sending";
  const done = log.sent + log.failed;
  const pct = log.total ? Math.round((done / log.total) * 100) : 0;
  const shown = log.entries;
  const from = log.matching ? (log.page - 1) * log.per_page + 1 : 0;
  const to = Math.min(log.matching || 0, log.page * log.per_page);

  return (
    <section className={compact ? "" : "rounded-[28px] bg-white clara-soft p-6 mb-5"} data-testid="send-log">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {sending && <span className="relative flex w-2.5 h-2.5"><span className="absolute inset-0 rounded-full bg-[#7380b6] animate-ping opacity-60" /><span className="relative w-2.5 h-2.5 rounded-full bg-[#7380b6]" /></span>}
            <h2 className="text-[15px] font-semibold text-slate-900">{sending ? "Sending now" : "Send log"}</h2>
            {log.campaign.mode === "simulation" && <span className="h-6 px-2.5 inline-flex items-center rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">Simulation</span>}
          </div>
          <p className="text-[13px] text-slate-500 mt-0.5 truncate" data-testid="send-log-summary">
            “{log.campaign.subject || log.campaign.name}” ·{" "}
            {sending
              ? `${done} of ${log.total} done${log.queued ? ` · ${log.queued} waiting` : ""}`
              : `Finished ${time(log.campaign.finished_at)} · ${log.sent} sent${log.failed ? ` · ${log.failed} failed` : ""}`}
          </p>
        </div>
        <div className="flex items-center gap-2 text-[12px]" aria-live="polite">
          <span className="h-7 px-2.5 rounded-full bg-emerald-50 text-emerald-700 inline-flex items-center gap-1.5 font-medium tabular-nums"><Check className="w-3 h-3" strokeWidth={3} />{log.sent}</span>
          <span className="h-7 px-2.5 rounded-full bg-red-50 text-red-700 inline-flex items-center gap-1.5 font-medium tabular-nums"><X className="w-3 h-3" strokeWidth={3} />{log.failed}</span>
          {sending && <span className="h-7 px-2.5 rounded-full bg-slate-100 text-slate-600 inline-flex items-center gap-1.5 font-medium tabular-nums"><Loader2 className="w-3 h-3 animate-spin" />{log.sending + log.queued}</span>}
        </div>
      </div>

      <div className="mt-4 h-1.5 rounded-full bg-slate-100 overflow-hidden flex" aria-hidden="true">
        <motion.div className="h-full bg-emerald-500" animate={{ width: `${log.total ? (log.sent / log.total) * 100 : 0}%` }} transition={{ duration: 0.5 }} />
        <motion.div className="h-full bg-red-500" animate={{ width: `${log.total ? (log.failed / log.total) * 100 : 0}%` }} transition={{ duration: 0.5 }} />
      </div>
      <div className="mt-1 text-[11px] text-slate-400 text-right tabular-nums">{pct}%</div>

      {/* Filter and position */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-0.5 bg-slate-100 rounded-full p-0.5" role="radiogroup" aria-label="Show">
          {[["", "All", log.sent + log.failed + log.sending], ["sent", "Sent", log.sent], ["failed", "Failed", log.failed]].map(([k, l, n]) => (
            <button key={k || "all"} type="button" role="radio" aria-checked={filter === k} onClick={() => pick(k)} data-testid={`send-log-filter-${k || "all"}`}
              className={`h-7 px-3 rounded-full text-xs font-medium tabular-nums transition-colors ${filter === k ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"}`}>
              {l} <span className="opacity-60">{n}</span>
            </button>
          ))}
        </div>
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
        <span className="ml-auto text-[12px] text-slate-500 tabular-nums" data-testid="send-log-range">
          {log.matching ? `${from}–${to} of ${log.matching}` : "Nothing here"}
        </span>
      </div>

      <div className="mt-2 rounded-2xl border border-slate-100 overflow-hidden" data-testid="send-log-list">
        <div ref={listRef} className={`${compact ? "max-h-[260px]" : "max-h-[520px]"} overflow-y-auto divide-y divide-slate-100`}>
          <AnimatePresence initial={false}>
            {shown.map((e) => (
              <motion.div key={e.id} layout initial={{ opacity: 0, y: -8, backgroundColor: "rgba(115,128,182,0.10)" }}
                animate={{ opacity: 1, y: 0, backgroundColor: "rgba(115,128,182,0)" }} transition={{ duration: 0.5 }}
                className={`flex items-center gap-3 ${compact ? "px-3 py-2" : "px-4 py-2.5"}`} data-testid="send-log-row" data-status={e.status}>
                <StatusIcon status={e.status} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] text-slate-900 truncate">
                    {e.email}{e.name && <span className="text-slate-400"> · {e.name}</span>}
                  </div>
                  {e.status === "failed" && e.error && <div className="text-[11px] text-red-600 truncate" title={e.error}>{e.error}</div>}
                </div>
                <span className={`text-[11px] shrink-0 font-medium ${e.status === "failed" ? "text-red-600" : e.status === "sent" ? "text-emerald-700" : "text-[var(--clara-link)]"}`}>
                  {e.status === "sent" ? "Sent" : e.status === "failed" ? "Failed" : "Sending…"}
                </span>
                <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap text-right shrink-0 min-w-[64px]">{time(e.at)}</span>
              </motion.div>
            ))}
          </AnimatePresence>
          {sending && log.queued > 0 && (
            <div className="px-4 py-2.5 text-[12px] text-slate-400">{log.queued} more waiting in line…</div>
          )}
        </div>
      </div>
      {log.pages > 1 && (
        <nav className="mt-3 flex items-center justify-center gap-1" aria-label="Pages" data-testid="send-log-pages">
          <button type="button" onClick={() => go(log.page - 1)} disabled={log.page <= 1 || busy}
            className="h-8 px-3 rounded-full text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-30" data-testid="send-log-prev">Previous</button>
          {Array.from({ length: log.pages }, (_, k) => k + 1)
            .filter((n) => n === 1 || n === log.pages || Math.abs(n - log.page) <= 1)
            .map((n, idx, arr) => (
              <span key={n} className="flex items-center">
                {idx > 0 && n - arr[idx - 1] > 1 && <span className="px-1 text-xs text-slate-400">…</span>}
                <button type="button" onClick={() => go(n)} disabled={busy} aria-current={n === log.page ? "page" : undefined}
                  className={`min-w-8 h-8 px-2 rounded-full text-xs font-medium tabular-nums ${n === log.page ? "bg-[#7380b6] text-white" : "text-slate-700 hover:bg-slate-100"}`}>{n}</button>
              </span>
            ))}
          <button type="button" onClick={() => go(log.page + 1)} disabled={log.page >= log.pages || busy}
            className="h-8 px-3 rounded-full text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-30" data-testid="send-log-next">Next</button>
        </nav>
      )}
    </section>
  );
}
