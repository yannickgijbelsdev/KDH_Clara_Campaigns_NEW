import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { Check, Loader2, Send, X } from "lucide-react";
import api, { BG, pollWhileVisible } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import SendLog from "@/components/SendLog";

/*
 * A round head in the bottom-right stack (above the AI connector head, or above
 * your avatar) while newsletters go out: a spinner while sending, a check when
 * everything went out, a cross when something failed. Click it for the live log.
 */

const DISMISSED = "cc_sending_dismissed";

function readDismissed() {
  try { return JSON.parse(sessionStorage.getItem(DISMISSED) || "[]"); } catch { return []; }
}

export function useSendingHead() {
  const { activeCompany } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(readDismissed);

  const load = useCallback(() => api.get("/sending", BG).then(({ data }) => setRows(data.campaigns || [])).catch(() => {}), []);
  const anySending = rows.some((c) => c.status === "sending");

  // Checked quietly: right away, after you press Send, every few seconds while something goes out,
  // otherwise once a minute — and only while you're looking at the app.
  useEffect(() => {
    load();
    const now = () => load();
    window.addEventListener("clara-sending", now);
    return () => window.removeEventListener("clara-sending", now);
  }, [load, activeCompany]);
  useEffect(() => pollWhileVisible(load, anySending ? 4000 : 60000), [load, anySending, activeCompany]);

  const visible = rows.filter((c) => c.status === "sending" || !dismissed.includes(c.id));
  const sending = visible.some((c) => c.status === "sending");
  const failed = visible.reduce((n, c) => n + c.failed, 0);
  const total = visible.reduce((n, c) => n + c.total, 0);
  const done = visible.reduce((n, c) => n + c.sent + c.failed, 0);
  const state = sending ? "sending" : failed ? "failed" : "sent";

  useEffect(() => { if (!visible.length) setOpen(false); }, [visible.length]);

  const hide = () => {
    const ids = [...new Set([...dismissed, ...visible.filter((c) => c.status !== "sending").map((c) => c.id)])];
    setDismissed(ids);
    try { sessionStorage.setItem(DISMISSED, JSON.stringify(ids)); } catch { /* storage unavailable */ }
    setOpen(false);
  };

  const label = sending ? `Sending ${done} of ${total}` : failed ? `${failed} failed` : "All sent";
  const head = visible.length ? (
    <motion.button key="sending-head" type="button" layout onClick={() => setOpen((o) => !o)}
      initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }}
      className="group relative w-14 h-14 rounded-full bg-white clara-soft shadow-[0_12px_30px_rgba(16,24,40,0.18)] flex items-center justify-center"
      aria-label={`Newsletters: ${label}. Open the live log.`} title={label} data-testid="sending-head" data-state={state}>
      {sending && (
        <svg className="absolute inset-0 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
          <circle cx="28" cy="28" r="25" fill="none" stroke="rgba(115,128,182,0.18)" strokeWidth="3" />
          <motion.circle cx="28" cy="28" r="25" fill="none" stroke="#7380b6" strokeWidth="3" strokeLinecap="round"
            strokeDasharray={2 * Math.PI * 25} animate={{ strokeDashoffset: 2 * Math.PI * 25 * (1 - (total ? done / total : 0)) }} transition={{ duration: 0.6 }} />
        </svg>
      )}
      <Send className={`w-5 h-5 ${sending ? "text-[#7380b6]" : "text-slate-600"}`} />
      {/* Status dot: spinner, check or cross */}
      <span className={`absolute -top-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center ring-2 ring-white text-white ${
        state === "sending" ? "bg-[#7380b6]" : state === "failed" ? "bg-red-500" : "bg-emerald-500"}`} data-testid="sending-head-status">
        {state === "sending" ? <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={2.5} />
          : state === "failed" ? <X className="w-3.5 h-3.5" strokeWidth={3} /> : <Check className="w-3.5 h-3.5" strokeWidth={3} />}
      </span>
      {sending && total > 0 && (
        <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 h-4 px-1.5 rounded-full bg-[#18181b] text-white text-[9px] font-bold tabular-nums flex items-center ring-2 ring-white">{done}/{total}</span>
      )}
      <span className="pointer-events-none absolute right-full mr-3 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-xl bg-[#18181b] text-white text-xs font-medium px-3 py-1.5 opacity-0 group-hover:opacity-100 transition-opacity">{label}</span>
    </motion.button>
  ) : null;

  const panel = (
    <AnimatePresence>
      {open && visible.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }}
          className="fixed z-[75] bottom-[92px] right-[92px] w-[440px] max-w-[calc(100vw-120px)] max-h-[calc(100vh-140px)] bg-white rounded-[28px] clara-soft shadow-2xl flex flex-col overflow-hidden"
          data-testid="sending-panel">
          <div className="flex items-center gap-2 px-5 pt-4 pb-3 border-b border-slate-100">
            <div className="flex-1 min-w-0">
              <div className="text-[15px] font-semibold text-slate-900">Newsletters going out</div>
              <div className="text-[12px] text-slate-500">{label}</div>
            </div>
            {!sending && <button type="button" onClick={hide} className="h-8 px-3 rounded-full text-xs text-slate-600 hover:bg-slate-100" data-testid="sending-hide">Hide</button>}
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100"><X className="w-4 h-4" /></button>
          </div>
          <div className="overflow-y-auto px-5 py-4 space-y-6">
            {visible.map((c) => (
              <div key={c.id}>
                <SendLog compact campaignId={c.id} onFinished={load} />
                <button type="button" onClick={() => { setOpen(false); navigate(`/campaigns/${c.id}/analytics`); }}
                  className="mt-2 text-xs text-[var(--clara-link)] hover:underline">Open results</button>
              </div>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
  return { head, panel };
}
