import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { format, subDays } from "date-fns";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import AppLayout from "@/components/AppLayout";
import LoadingSkeleton, { Bone } from "@/components/LoadingSkeleton";
import api from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { FocusAmbience, FocusIcon, SkyAmbience, SkyIcon } from "@/components/SkyScene";
import { openFocus, setPresence, useKoodhPresence } from "@/lib/koodhPresence";
import { ChartTooltip, LegendChips, Gradient, RateRing, Sparkline, SERIES, AXIS_TICK, GRID, shortDate } from "@/components/charts";
import { ChevronRight, Search } from "lucide-react";
import ScheduledCountdown from "@/components/ScheduledCountdown";

const TAG = {
  sent: "bg-emerald-50 text-emerald-700",
  draft: "bg-slate-100 text-slate-600",
  sending: "bg-amber-50 text-amber-700",
  scheduled: "bg-sky-50 text-sky-700",
  failed: "bg-red-50 text-red-700",
};
const DOT = { sent: "bg-emerald-500", draft: "bg-slate-400", sending: "bg-amber-500", scheduled: "bg-sky-500", failed: "bg-red-500" };

const rise = (i = 0) => ({
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.4, delay: 0.04 * i, ease: [0.2, 0.8, 0.2, 1] },
});

/* Section card, the same as on Clara's home page. */
function Card({ title, action, onAction, children, i = 0, className = "", testId }) {
  return (
    <motion.section {...rise(i)} className={`rounded-[28px] bg-white clara-soft p-6 ${className}`} data-testid={testId}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
          {action && (
            <button type="button" onClick={onAction} className="inline-flex items-center gap-1 text-[13px] font-medium text-slate-500 hover:text-slate-900">
              {action} <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
      {children}
    </motion.section>
  );
}

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  // Each card shows Clara's loading shapes until its own data is in.
  const [loaded, setLoaded] = useState({ data: false, campaigns: false, trend: false });
  const done = (k) => setLoaded((l) => ({ ...l, [k]: true }));
  const [trend, setTrend] = useState(null);
  const [query, setQuery] = useState("");
  const [hidden, setHidden] = useState(() => new Set());
  const [now, setNow] = useState(() => new Date());
  const navigate = useNavigate();
  const { user, can } = useAuth();

  useEffect(() => {
    api.get("/dashboard").then((r) => setData(r.data)).catch(() => {}).finally(() => done("data"));
    api.get("/campaigns").then((r) => setCampaigns(r.data)).catch(() => {}).finally(() => done("campaigns"));
    const to = format(new Date(), "yyyy-MM-dd");
    const from = format(subDays(new Date(), 29), "yyyy-MM-dd");
    api.get(`/analytics?from=${from}&to=${to}`).then((r) => setTrend(r.data)).catch(() => {}).finally(() => done("trend"));
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  const hour = now.getHours();
  const greeting = hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const firstName = user?.name?.split(" ")[0] || "";
  const presence = useKoodhPresence();
  const focusing = !!presence?.linked && presence.status === "focus";

  const attention = useMemo(() => {
    const drafts = campaigns.filter((c) => c.status === "draft").length;
    const scheduled = campaigns.filter((c) => c.status === "scheduled").length;
    const list = [];
    if (drafts) list.push({ id: "drafts", value: drafts, label: `draft${drafts === 1 ? "" : "s"} to finish`, onClick: () => navigate("/campaigns") });
    if (scheduled) list.push({ id: "scheduled", value: scheduled, label: `scheduled to send`, onClick: () => navigate("/campaigns") });
    if (data?.total_unsubscribed) list.push({ id: "unsub", value: data.total_unsubscribed, label: "unsubscribed", onClick: () => navigate("/contacts") });
    return list;
  }, [campaigns, data, navigate]);

  const filtered = campaigns.filter((c) => [c.name, c.subject].join(" ").toLowerCase().includes(query.toLowerCase()));
  const series = trend?.timeseries || [];
  const totals30 = {
    sent: series.reduce((a, d) => a + (d.sent || 0), 0),
    opened: series.reduce((a, d) => a + (d.opened || 0), 0),
    clicked: series.reduce((a, d) => a + (d.clicked || 0), 0),
  };
  const growth = (trend?.subscriber_growth || []).map((d) => d.added || 0);
  const toggle = (k) => setHidden((h) => { const n = new Set(h); n.has(k) ? n.delete(k) : n.add(k); return n; });

  return (
    <AppLayout wide={false}>
      <div className="flex flex-col gap-8 pt-6">
        <motion.header {...rise(0)} className="relative flex flex-wrap items-end gap-5 px-1">
          {/* Sky behind the greeting, as in Clara: sun rays, stars, shooting stars and birds by time of day */}
          {focusing ? <FocusAmbience className="-inset-x-6 -top-6 -bottom-2" /> : <SkyAmbience now={now} className="-inset-x-6 -top-6 -bottom-2" />}
          <div className="relative min-w-0">
            {focusing ? (
              <h1 className="text-[34px] sm:text-[40px] leading-tight font-bold tracking-tight text-slate-900" data-testid="focus-greeting">
                <FocusIcon />Keep focusing{firstName ? `, ${firstName}` : ""}
              </h1>
            ) : (
              <h1 className="text-[34px] sm:text-[40px] leading-tight font-bold tracking-tight text-slate-900" data-testid="dashboard-greeting">
                <SkyIcon now={now} />{greeting}{firstName ? `, ${firstName}` : ""}
              </h1>
            )}
            {focusing && (
              <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="focus-bar">
                <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-violet-50 text-violet-700 text-[12px] font-medium">
                  <span className="relative w-1.5 h-1.5 rounded-full bg-violet-500"><span className="absolute inset-0 rounded-full bg-violet-500 clara-ping" /></span>
                  Focus mode{presence.focus?.since ? ` since ${new Date(presence.focus.since).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}{presence.focus?.until ? ` · until ${new Date(presence.focus.until).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}
                </span>
                <button type="button" onClick={openFocus} className="h-7 px-3 rounded-full text-[12px] font-medium text-slate-600 hover:bg-slate-100">Change</button>
                <button type="button" onClick={() => setPresence({ status: "online" })} className="h-7 px-3 rounded-full text-[12px] font-medium bg-violet-500 hover:bg-violet-600 text-white" data-testid="focus-off">Turn off focus</button>
              </div>
            )}
            <p className="mt-1 text-[15px] text-slate-500" data-testid="dashboard-clock">
              {now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · {now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
            </p>
          </div>
          <div className="relative ml-auto flex items-center gap-2">
            {can("drafts") && <button data-testid="new-campaign-btn" onClick={() => navigate("/campaigns/new")}
              className="h-11 px-4 rounded-full text-sm font-medium inline-flex items-center gap-2 bg-[#7380b6] hover:bg-[#5f6ca3] text-white">New campaign</button>}
            <button onClick={() => navigate("/contacts")} className="h-11 px-4 rounded-full text-sm font-medium bg-white clara-soft text-slate-700 hover:text-slate-900">Contacts</button>
            <button onClick={() => navigate("/analytics")} className="h-11 px-4 rounded-full text-sm font-medium bg-white clara-soft text-slate-700 hover:text-slate-900">Analytics</button>
          </div>
        </motion.header>

        {!(loaded.data && loaded.campaigns) ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-label="Loading" data-testid="dashboard-attention-loading">
            {[0, 1, 2].map((i) => (
              <div key={i} className="p-4 rounded-[22px] bg-white clara-soft space-y-2.5">
                <Bone className="h-5 w-10 rounded-lg" />
                <Bone className="h-2.5 w-28 rounded-full" />
              </div>
            ))}
          </div>
        ) : !attention.length ? (
          <motion.div {...rise(1)} className="px-1 text-sm text-slate-500" data-testid="dashboard-all-clear">Nothing needs your attention right now.</motion.div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="dashboard-attention">
            {attention.map((it, i) => (
              <motion.button key={it.id} {...rise(i + 1)} type="button" onClick={it.onClick} data-testid={`attention-${it.id}`}
                className="group flex items-center gap-3.5 p-4 rounded-[22px] bg-white clara-soft clara-hover text-left">
                <span className="min-w-0 flex-1">
                  <span className="block text-[22px] leading-none font-bold text-slate-900 tabular-nums">{it.value}</span>
                  <span className="block mt-1 text-[12.5px] text-slate-500 truncate">{it.label}</span>
                </span>
              </motion.button>
            ))}
          </div>
        )}

        <Card title="Last 30 days" action="Analytics" onAction={() => navigate("/analytics")} i={4} testId="dashboard-trend">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
            {loaded.trend && loaded.data ? (<>
            <LegendChips keys={["sent", "opened", "clicked"]} totals={totals30} hidden={hidden} onToggle={toggle} />
            <div className="flex items-center gap-4">
              <RateRing value={data?.open_rate} color={SERIES.opened.color} label="opened" size={68} />
              <RateRing value={data?.click_rate} color={SERIES.clicked.color} label="clicked" size={68} />
            </div>
            </>) : (<>
              <div className="flex gap-2">{[0, 1, 2].map((i) => <Bone key={i} className="h-8 w-24 rounded-full" />)}</div>
              <div className="flex gap-4"><Bone className="w-[68px] h-[68px] rounded-full" /><Bone className="w-[68px] h-[68px] rounded-full" /></div>
            </>)}
          </div>
          {!loaded.trend ? (
            <div className="relative h-[240px]" role="status" aria-label="Loading">
              <Bone className="absolute inset-x-0 bottom-0 h-full rounded-2xl opacity-60" />
              <div className="absolute inset-x-6 bottom-6 flex items-end gap-2 h-[70%]">
                {[38, 62, 30, 80, 46, 70, 34, 90, 55, 40, 68, 50].map((h, k) => <Bone key={k} className="flex-1 rounded-t-lg" style={{ height: `${h}%` }} />)}
              </div>
            </div>
          ) : totals30.sent || totals30.opened ? (
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={series} margin={{ left: -18, right: 6, top: 6, bottom: 0 }}>
                <defs>
                  {["sent", "opened", "clicked"].map((k) => <Gradient key={k} id={`dash-${k}`} color={SERIES[k].color} />)}
                </defs>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={32} />
                <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip />} cursor={{ stroke: "rgba(115,128,182,.35)", strokeWidth: 1 }} />
                {["sent", "opened", "clicked"].map((k) => (
                  <Area key={k} type="monotone" dataKey={k} name={SERIES[k].label} hide={hidden.has(k)}
                    stroke={SERIES[k].color} strokeWidth={2.5} fill={`url(#dash-${k})`}
                    activeDot={{ r: 5, strokeWidth: 3, stroke: "var(--clara-surface)" }} dot={false} />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="clara-well py-14 text-center text-sm text-slate-500">Send your first campaign to see opens and clicks here.</div>
          )}
        </Card>

        <div className="grid gap-6 items-start lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Card title="Recent campaigns" action="All campaigns" onAction={() => navigate("/campaigns")} i={5} testId="dashboard-recent">
            <div className="relative mb-3">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input data-testid="dashboard-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search campaigns…"
                className="w-full h-10 pl-10 pr-3 text-sm rounded-full border border-slate-200 outline-none" />
            </div>
            {!loaded.campaigns ? (
              <LoadingSkeleton rows={4} className="-mx-4" />
            ) : !campaigns.length ? (
              <div className="clara-well px-4 py-10 text-center text-sm text-slate-500">
                No campaigns yet. Create your first newsletter.
              </div>
            ) : !filtered.length ? (
              <div className="py-10 text-center text-slate-400 text-sm">No campaigns match “{query}”.</div>
            ) : (
              <div className="-mx-2">
                {filtered.slice(0, 6).map((c) => {
                  const sent = c.stats?.sent || 0;
                  const rate = sent ? Math.round(((c.stats?.opened || 0) / sent) * 100) : null;
                  return (
                    <button key={c.id} data-testid={`recent-${c.id}`} onClick={() => navigate(`/campaigns/${c.id}/analytics`)}
                      className="w-full flex items-center gap-3 px-2 py-2.5 rounded-2xl hover:bg-slate-50 text-left">
                      <span className={`h-2.5 w-2.5 rounded-full shrink-0 ml-1 ${DOT[c.status] || DOT.draft}`} />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-medium text-slate-900 truncate">{c.name}</span>
                        {c.status === "scheduled" && c.scheduled_at ? (
                          <span className="flex items-center gap-2 mt-0.5 min-w-0">
                            <ScheduledCountdown at={c.scheduled_at} className="shrink-0" />
                            <span className="text-xs text-slate-400 truncate">{new Date(c.scheduled_at).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                          </span>
                        ) : (
                          <span className="block text-xs text-slate-500 truncate">{sent} sent · {c.stats?.opened || 0} opened · {c.stats?.clicked || 0} clicked</span>
                        )}
                      </span>
                      {rate != null && (
                        <span className="hidden sm:flex items-center gap-2 w-24" title={`${rate}% opened`}>
                          <span className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${rate}%` }} />
                          </span>
                          <span className="text-[11px] tabular-nums text-slate-500 w-8 text-right">{rate}%</span>
                        </span>
                      )}
                      <span className={`text-[11px] font-medium capitalize rounded-full px-2.5 py-1 ${TAG[c.status] || TAG.draft}`}>{c.status}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          <Card title="Audience" action="Contacts" onAction={() => navigate("/contacts")} i={6} testId="dashboard-audience">
            {!(loaded.data && loaded.trend) ? (
              <div className="space-y-4" role="status" aria-label="Loading">
                <div className="flex items-end justify-between"><Bone className="h-9 w-28 rounded-xl" /><Bone className="h-4 w-12 rounded-full" /></div>
                <Bone className="h-14 w-full rounded-xl" />
                <div className="grid grid-cols-2 gap-2"><Bone className="h-[62px] rounded-2xl" /><Bone className="h-[62px] rounded-2xl" /></div>
              </div>
            ) : (<>
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-[34px] leading-none font-bold tracking-tight text-slate-900 tabular-nums">{(data?.total_contacts ?? 0).toLocaleString("en-GB")}</div>
                <div className="mt-1.5 text-[13px] text-slate-500">subscribed contacts</div>
              </div>
              <div className="text-right">
                <div className="text-[15px] font-semibold text-emerald-600 tabular-nums">+{growth.reduce((a, b) => a + b, 0)}</div>
                <div className="text-[11px] text-slate-500">last 30 days</div>
              </div>
            </div>
            <div className="mt-4"><Sparkline values={growth} color="#7380b6" height={56} /></div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="clara-well px-3.5 py-3">
                <div className="text-[18px] font-bold text-slate-900 tabular-nums">{data?.total_campaigns ?? 0}</div>
                <div className="text-[11.5px] text-slate-500">campaigns</div>
              </div>
              <div className="clara-well px-3.5 py-3">
                <div className="text-[18px] font-bold text-slate-900 tabular-nums">{(data?.total_sent ?? 0).toLocaleString("en-GB")}</div>
                <div className="text-[11.5px] text-slate-500">emails sent</div>
              </div>
            </div>
            </>)}
          </Card>
        </div>
      </div>
    </AppLayout>
  );
}
