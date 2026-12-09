import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { format, formatDistanceToNow, parseISO, subDays } from "date-fns";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import { toast } from "sonner";
import { Copy, Loader2, RefreshCw, Trash2 } from "lucide-react";
import AppLayout, { HeaderButton, PageTabs } from "@/components/AppLayout";
import { useAuth } from "@/context/AuthContext";

import LoadingSkeleton from "@/components/LoadingSkeleton";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ConfirmDialog";
import { ChartTooltip, LegendChips, Gradient, Sparkline, AXIS_TICK, GRID, shortDate } from "@/components/charts";
import api, { formatApiErrorDetail, BG, pollWhileVisible } from "@/lib/api";

/*
 * QR codes from Clara's content library, followed in Clara Campaigns through
 * the API link each QR code has in Clara. Scans are read from Clara; nothing
 * here can change the QR code itself.
 */

const RANGES = [{ id: 7, label: "7 days" }, { id: 30, label: "30 days" }, { id: 90, label: "90 days" }, { id: 365, label: "1 year" }];
const QR_SERIES = {
  scans: { label: "Scans", color: "#7380b6" },
  unique: { label: "Unique visitors", color: "#10b981" },
};
const SLICE = ["#7380b6", "#10b981", "#f59e0b", "#38bdf8", "#f43f5e", "#a78bfa", "#94a3b8"];
const DEVICE_LABEL = { mobile: "Phone", tablet: "Tablet", desktop: "Computer" };

/** One row per day of the period, also the days without scans, so the chart doesn't skip time. */
function fillDays(rows, days) {
  const map = Object.fromEntries((rows || []).map((r) => [r.date, r]));
  return Array.from({ length: days }, (_, i) => {
    const d = format(subDays(new Date(), days - 1 - i), "yyyy-MM-dd");
    return { date: d, scans: map[d]?.scans || 0, unique: map[d]?.unique || 0 };
  });
}

const ago = (iso) => (iso ? formatDistanceToNow(parseISO(iso), { addSuffix: true }) : "never");

function Panel({ title, action, children, className = "", testid }) {
  return (
    <section data-testid={testid} className={`rounded-[28px] bg-white clara-soft p-6 min-w-0 ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

function Kpi({ label, value, sub, spark, color = "#7380b6", testid }) {
  return (
    <div data-testid={testid} className="rounded-[22px] bg-white clara-soft p-4 pb-3 flex flex-col">
      <span className="text-[13px] text-slate-500">{label}</span>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-[28px] leading-none font-bold tracking-tight text-slate-900 tabular-nums">{value ?? 0}</span>
        {sub && <span className="text-[12px] text-slate-500">{sub}</span>}
      </div>
      <div className="mt-2">{spark ? <Sparkline values={spark} color={color} height={34} /> : <div style={{ height: 34 }} />}</div>
    </div>
  );
}

function ScansChart({ rows, days, height = 280, id = "qr" }) {
  const [hidden, setHidden] = useState(() => new Set());
  const data = useMemo(() => fillDays(rows, days), [rows, days]);
  const totals = { scans: data.reduce((a, r) => a + r.scans, 0), unique: data.reduce((a, r) => a + r.unique, 0) };
  const toggle = (k) => setHidden((h) => { const n = new Set(h); n.has(k) ? n.delete(k) : n.add(k); return n; });
  return (
    <>
      <div className="mb-4"><LegendChips keys={["scans", "unique"]} totals={totals} hidden={hidden} onToggle={toggle} meta={QR_SERIES} /></div>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={data} margin={{ left: -18, right: 6, top: 8, bottom: 0 }}>
          <defs>{Object.entries(QR_SERIES).map(([k, m]) => <Gradient key={k} id={`${id}-${k}`} color={m.color} />)}</defs>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={32} />
          <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
          <Tooltip content={<ChartTooltip />} cursor={{ stroke: "rgba(115,128,182,.35)", strokeWidth: 1 }} />
          {Object.entries(QR_SERIES).map(([k, m]) => (
            <Area key={k} type="monotone" dataKey={k} name={m.label} hide={hidden.has(k)} stroke={m.color} strokeWidth={2.5}
              fill={`url(#${id}-${k})`} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "var(--clara-surface)" }} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </>
  );
}

/** Donut with the total in the middle and a legend with percentages. */
function Donut({ rows, label = "scans", names = {} }) {
  const data = (rows || []).slice(0, 6).map((r, i) => ({ name: names[r.value] || r.value, value: r.scans, color: SLICE[i % SLICE.length] }));
  const rest = (rows || []).slice(6).reduce((a, r) => a + r.scans, 0);
  if (rest) data.push({ name: "Other", value: rest, color: SLICE[6] });
  const total = data.reduce((a, r) => a + r.value, 0);
  if (!total) return <div className="clara-well py-12 text-center text-sm text-slate-500">No scans in this period.</div>;
  return (
    <>
      <div className="relative">
        <ResponsiveContainer width="100%" height={170}>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={54} outerRadius={76} paddingAngle={3} cornerRadius={7} stroke="none">
              {data.map((e, i) => <Cell key={i} fill={e.color} />)}
            </Pie>
            <Tooltip content={<ChartTooltip labelFormatter={() => null} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[22px] font-bold leading-none tabular-nums text-slate-900">{total}</span>
          <span className="text-[11px] text-slate-500 mt-1">{label}</span>
        </div>
      </div>
      <div className="space-y-2 mt-3">
        {data.map((e) => (
          <div key={e.name} className="flex items-center justify-between text-[13px]">
            <span className="flex items-center gap-2 text-slate-600 min-w-0"><span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: e.color }} /><span className="truncate">{e.name}</span></span>
            <span className="tabular-nums"><b className="text-slate-900">{e.value}</b> <span className="text-slate-400">· {Math.round((e.value / total) * 100)}%</span></span>
          </div>
        ))}
      </div>
    </>
  );
}

/** Horizontal bars for places and campaigns: easy to read with long names. */
function Bars({ rows, color = "#7380b6", empty = "No scans in this period.", onClick }) {
  const list = (rows || []).filter((r) => r.scans > 0).slice(0, 10);
  const max = Math.max(1, ...list.map((r) => r.scans));
  if (!list.length) return <div className="clara-well py-12 text-center text-sm text-slate-500">{empty}</div>;
  return (
    <div className="space-y-3">
      {list.map((r) => (
        <button type="button" key={r.id || r.value} onClick={onClick ? () => onClick(r) : undefined} disabled={!onClick}
          className={`block w-full text-left ${onClick ? "group" : "cursor-default"}`}>
          <div className="flex items-center justify-between gap-3 text-[13px] mb-1">
            <span className={`truncate text-slate-700 ${onClick ? "group-hover:text-slate-900" : ""}`}>{r.label || r.value}</span>
            <span className="font-semibold tabular-nums text-slate-900">{r.scans}</span>
          </div>
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${(r.scans / max) * 100}%`, background: color }} />
          </div>
        </button>
      ))}
    </div>
  );
}

function AddDialog({ open, onOpenChange, initialLink, onAdded }) {
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setLink(initialLink || ""); setName(""); } }, [open, initialLink]);

  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post("/qr", { api_link: link.trim(), name: name.trim() || undefined });
      toast.success(`Following “${data.name}”`);
      onAdded(data);
      onOpenChange(false);
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail) || "Could not add this QR code");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-[28px] bg-white border-slate-200 p-6" data-testid="qr-add-dialog">
        <DialogTitle className="text-lg text-slate-900">Follow a QR code from Clara</DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          In Clara, open the QR code in the content library and copy the <b className="text-slate-700">API link (Clara Campaigns)</b>.
          Clara Campaigns only reads the scans; the QR code itself stays in Clara.
        </DialogDescription>
        <form onSubmit={add} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="qr-link" className="text-sm text-slate-700">API link</label>
            <input id="qr-link" value={link} onChange={(e) => setLink(e.target.value)} required autoFocus data-testid="qr-link-input"
              placeholder="https://clr.koodh.com/api/public/qr/…/stats?token=…"
              className="w-full h-11 rounded-2xl border border-slate-200 px-4 text-sm font-mono" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="qr-name" className="text-sm text-slate-700">Name <span className="text-slate-400">(optional)</span></label>
            <input id="qr-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} data-testid="qr-name-input"
              placeholder="Uses the label from Clara" className="w-full h-11 rounded-2xl border border-slate-200 px-4 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => onOpenChange(false)} className="h-10 px-4 rounded-full text-sm text-slate-600 hover:bg-slate-100">Cancel</button>
            <button type="submit" disabled={busy || !link.trim()} data-testid="qr-add-submit"
              className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium disabled:opacity-50">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Follow QR code
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EmptyState({ onAdd }) {
  return (
    <section className="rounded-[28px] bg-white clara-soft p-8 max-w-2xl" data-testid="qr-empty">
      <h2 className="text-base font-semibold text-slate-900">Follow your QR codes from Clara</h2>
      <p className="mt-1 text-sm text-slate-500">See how often posters, flyers and on-air visuals are scanned, on which devices and where.</p>
      <ol className="mt-5 space-y-3">
        {["In Clara, open the content library and the QR code you want to follow.",
          "Copy the API link (Clara Campaigns) under Tracking.",
          "Paste it here. The scans show up right away and keep updating."].map((s, i) => (
          <li key={i} className="flex gap-3 text-sm text-slate-700">
            <span className="w-6 h-6 shrink-0 rounded-full bg-[#7380b6]/10 text-[#5f6ca3] text-xs font-medium flex items-center justify-center">{i + 1}</span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      {onAdd && <button type="button" onClick={onAdd} className="mt-6 h-11 px-5 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium">Follow a QR code</button>}
    </section>
  );
}

/* ---------- Overview of every followed QR code ---------- */

export default function QrCodes() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    api.get(`/qr/overview?days=${days}`).then(({ data }) => { setData(data); setFailed(false); }).catch(() => setFailed(true));
  }, [days]);
  useEffect(() => { load(); }, [load]);

  // Clara's "Follow in Clara Campaigns" button opens this page with #add=<API link>.
  // A fragment never reaches a server or its logs, so the token stays out of them.
  const [incoming] = useState(() => {
    const m = window.location.hash.match(/^#add=(.+)$/);
    return m ? decodeURIComponent(m[1]) : params.get("add") || "";
  });
  useEffect(() => {
    if (!incoming) return;
    if (!can("manage")) { toast.error("Only workspace managers can follow QR codes here."); window.history.replaceState(null, "", window.location.pathname); return; }
    setAdding(true);
    window.history.replaceState(null, "", window.location.pathname);
    if (params.get("add")) { params.delete("add"); setParams(params, { replace: true }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const closeAdd = (v) => setAdding(v);

  const items = data?.items || [];
  const daily = useMemo(() => fillDays(data?.by_day, days), [data, days]);
  const perCode = (data?.per_code || []).map((r) => ({ ...r, label: r.name }));

  return (
    <AppLayout title="QR codes" subtitle="Scans of your QR codes from Clara's content library"
      actions={<>
        <PageTabs value={days} onChange={setDays} tabs={RANGES.map((r) => ({ ...r, testId: `qr-range-${r.id}` }))} />
        {can("manage") && <HeaderButton primary onClick={() => setAdding(true)} testid="qr-add-btn">Follow QR code</HeaderButton>}
      </>}>
      <AddDialog open={adding} onOpenChange={closeAdd} initialLink={incoming}
        onAdded={(qr) => { load(); navigate(`/qr/${qr.id}`); }} />

      {!data && !failed ? <LoadingSkeleton variant="page" /> : failed ? (
        <div className="clara-well py-16 text-center text-sm text-slate-500">Couldn't load your QR codes. <button className="clara-link" onClick={load}>Try again</button></div>
      ) : !items.length ? <EmptyState onAdd={can("manage") ? () => setAdding(true) : null} /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi testid="qr-kpi-scans" label="Scans" value={data.period_scans} sub={`last ${days} days`} spark={daily.map((r) => r.scans)} />
            <Kpi testid="qr-kpi-unique" label="Unique visitors" value={data.period_unique} sub={`last ${days} days`} spark={daily.map((r) => r.unique)} color="#10b981" />
            <Kpi testid="qr-kpi-all" label="Scans all time" value={data.all_time_scans} />
            <Kpi testid="qr-kpi-codes" label="QR codes followed" value={data.codes} />
          </div>

          <Panel title="Scans per day" testid="qr-chart-days"><ScansChart rows={data.by_day} days={days} id="qro" /></Panel>

          <div className="grid gap-5 lg:grid-cols-3">
            <Panel title="Devices"><Donut rows={data.by_device} names={DEVICE_LABEL} /></Panel>
            <Panel title="Countries"><Bars rows={data.by_country} color="#10b981" /></Panel>
            <Panel title="Most scanned"><Bars rows={perCode} onClick={(r) => navigate(`/qr/${r.id}`)} /></Panel>
          </div>

          <Panel title="Your QR codes" testid="qr-list">
            <div className="-mx-2">
              {items.map((q) => (
                <button key={q.id} type="button" onClick={() => navigate(`/qr/${q.id}`)} data-testid={`qr-row-${q.id}`}
                  className="w-full flex items-center gap-4 px-2 py-3 rounded-2xl hover:bg-slate-50 text-left">
                  <span className={`h-2.5 w-2.5 rounded-full shrink-0 ml-1 ${q.sync_error ? "bg-red-500" : q.tracking_enabled === false ? "bg-slate-400" : "bg-emerald-500"}`} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-slate-900 truncate">{q.name}</span>
                    <span className="block text-xs text-slate-500 truncate">
                      {q.sync_error ? <span className="text-red-600">{q.sync_error}</span>
                        : <>{(q.target_url || "").replace(/^https?:\/\//, "")}{q.content_title ? ` · ${q.content_title}` : ""}</>}
                    </span>
                  </span>
                  <span className="hidden sm:block text-right">
                    <span className="block text-sm font-semibold tabular-nums text-slate-900">{q.scans ?? 0}</span>
                    <span className="block text-[11px] text-slate-500">{q.unique_scans ?? 0} unique</span>
                  </span>
                  <span className="hidden md:block w-32 text-right text-xs text-slate-500">last scan {ago(q.last_scan_at)}</span>
                </button>
              ))}
            </div>
          </Panel>
        </div>
      )}
    </AppLayout>
  );
}

/* ---------- One QR code ---------- */

export function QrCodeDetail() {
  const { can } = useAuth();
  const { id } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback((refresh = false, background = false) => {
    if (!background) setBusy(true);
    api.get(`/qr/${id}/stats?days=${days}${refresh ? "&refresh=true" : ""}`, background ? BG : undefined)
      .then(({ data }) => { setData(data); setError(""); })
      .catch((e) => { if (e.response?.status === 404) navigate("/qr"); else setError(formatApiErrorDetail(e.response?.data?.detail) || "Couldn't load the scans."); })
      .finally(() => setBusy(false));
  }, [id, days, navigate]);
  useEffect(() => { load(); }, [load]);
  // Keep the numbers live while you're looking at this page (quietly, no loading bar).
  useEffect(() => pollWhileVisible(() => load(false, true), 60000), [load]);

  const remove = async () => {
    const ok = await confirm({ title: `Stop following “${data?.link?.name}”?`, message: "The QR code keeps working in Clara; it just disappears from Clara Campaigns.", confirmText: "Stop following" });
    if (!ok) return;
    await api.delete(`/qr/${id}`);
    navigate("/qr");
  };

  const copy = (text) => { navigator.clipboard?.writeText(text); toast.success("Tracking link copied"); };
  const link = data?.link;
  const t = data?.totals || {};
  const daily = useMemo(() => fillDays(data?.by_day, days), [data, days]);
  const periodScans = daily.reduce((a, r) => a + r.scans, 0);
  const busiest = daily.reduce((best, r) => (r.scans > (best?.scans || 0) ? r : best), null);

  return (
    <AppLayout title={link?.name || "QR code"} subtitle={link ? (link.content_title ? `In Clara: ${link.content_title}` : `Code ${link.code}`) : ""}
      actions={<>
        <PageTabs value={days} onChange={setDays} tabs={RANGES} />
        <HeaderButton onClick={() => navigate("/qr")}>All QR codes</HeaderButton>
        <HeaderButton icon={RefreshCw} onClick={() => load(true)} aria-label="Refresh" disabled={busy} />
        {can("manage") && <HeaderButton icon={Trash2} onClick={remove} aria-label="Stop following" testid="qr-remove" />}
      </>}>
      {error && <div className="mb-6 rounded-2xl bg-red-50 text-red-700 text-sm px-4 py-3" data-testid="qr-error">{error}</div>}
      {!data ? (!error && <LoadingSkeleton variant="page" />) : (
        <div className="space-y-6">
          <section className="rounded-[22px] bg-white clara-soft px-5 py-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <span className="text-slate-500">Goes to</span>
            <a href={link.target_url} target="_blank" rel="noreferrer" className="clara-link truncate max-w-[420px] inline-flex items-center gap-1.5">
              {(link.target_url || "").replace(/^https?:\/\//, "")}
            </a>
            {link.tracking_url && (
              <span className="flex items-center gap-2 ml-auto">
                <span className="text-slate-500">Tracking link</span>
                <code className="text-xs font-mono text-slate-700">{link.tracking_url.replace(/^https?:\/\//, "")}</code>
                <button type="button" onClick={() => copy(link.tracking_url)} aria-label="Copy tracking link"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100"><Copy className="w-4 h-4" /></button>
              </span>
            )}
            {link.tracking_enabled === false && <span className="w-full text-xs text-amber-700">Tracking is switched off for this QR code in Clara, so new scans aren't counted.</span>}
          </section>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi testid="qr-detail-scans" label="Scans" value={periodScans} sub={`last ${days} days`} spark={daily.map((r) => r.scans)} />
            <Kpi label="Scans all time" value={t.scans} sub={`${t.unique_scans ?? 0} unique`} />
            <Kpi label="Busiest day" value={busiest ? busiest.scans : 0} sub={busiest ? format(parseISO(busiest.date), "d MMM") : "—"} />
            <Kpi label="Last scan" value={t.last_scan_at ? format(parseISO(t.last_scan_at), "d MMM") : "—"} sub={t.last_scan_at ? format(parseISO(t.last_scan_at), "HH:mm") : ""} />
          </div>

          <Panel title="Scans per day"><ScansChart rows={data.by_day} days={days} id="qrd" /></Panel>

          <div className="grid gap-5 lg:grid-cols-3">
            <Panel title="Devices"><Donut rows={data.by_device} names={DEVICE_LABEL} /></Panel>
            <Panel title="Operating systems"><Donut rows={data.by_os} /></Panel>
            <Panel title="Browsers"><Donut rows={data.by_browser} /></Panel>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Countries"><Bars rows={data.by_country} color="#10b981" /></Panel>
            <Panel title="Cities"><Bars rows={data.by_city} color="#f59e0b" /></Panel>
          </div>

          <Panel title="Latest scans">
            {!data.recent_scans.length ? <div className="clara-well py-10 text-center text-sm text-slate-500">No scans yet.</div> : (
              <div className="overflow-x-auto -mx-2">
                <table className="w-full text-sm">
                  <thead><tr className="text-left">
                    <th className="px-2 py-2">When</th><th className="px-2 py-2">Device</th><th className="px-2 py-2">System</th>
                    <th className="px-2 py-2">Browser</th><th className="px-2 py-2">Place</th><th className="px-2 py-2">New visitor</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.recent_scans.map((s) => (
                      <tr key={s.id}>
                        <td className="px-2 py-2.5 text-slate-700 whitespace-nowrap">{format(parseISO(s.scanned_at), "d MMM, HH:mm")}</td>
                        <td className="px-2 py-2.5 text-slate-600">{DEVICE_LABEL[s.device_type] || s.device_type || "—"}</td>
                        <td className="px-2 py-2.5 text-slate-600">{s.os || "—"}</td>
                        <td className="px-2 py-2.5 text-slate-600">{s.browser || "—"}</td>
                        <td className="px-2 py-2.5 text-slate-600">{[s.city, s.country].filter(Boolean).join(", ") || "—"}</td>
                        <td className="px-2 py-2.5">{s.unique ? <span className="text-[11px] font-medium rounded-full px-2.5 py-1 bg-emerald-50 text-emerald-700">New</span> : <span className="text-slate-400 text-xs">Returning</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <p className="text-xs text-slate-400">Scans come from Clara and refresh every minute. Clara doesn't keep IP addresses; unique visitors are counted per day.</p>
        </div>
      )}
    </AppLayout>
  );
}

