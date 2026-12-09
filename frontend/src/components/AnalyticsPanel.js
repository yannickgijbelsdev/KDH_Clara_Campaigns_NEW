import { Bone } from "@/components/LoadingSkeleton";
import { useEffect, useMemo, useState } from "react";
import { format, subDays, parseISO } from "date-fns";
import {
  AreaChart, Area, PieChart, Pie, Cell, BarChart, Bar, ReferenceLine,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import { Send } from "lucide-react";
import api from "@/lib/api";
import { PageTabs } from "@/components/AppLayout";
import { ChartTooltip, LegendChips, Gradient, Sparkline, SERIES, AXIS_TICK, GRID, shortDate } from "@/components/charts";
import { Calendar } from "@/components/ui/calendar";

const SEND_TYPE_META = {
  all: { label: "All subscribers", color: "#7380b6" },
  category: { label: "By category", color: "#10B981" },
  contacts: { label: "Selected contacts", color: "#F59E0B" },
  test: { label: "Test sends", color: "#38BDF8" },
  other: { label: "Other / legacy", color: "#CBD5E1" },
};
const PRESETS = [{ label: "7 days", days: 7 }, { label: "30 days", days: 30 }, { label: "90 days", days: 90 }];

function Kpi({ label, value, sub, testid, spark, color }) {
  return (
    <div data-testid={testid} className="rounded-[22px] bg-white clara-soft p-4 pb-3 flex flex-col">
      <div className="flex items-center gap-2.5">
        <span className="text-[13px] text-slate-500">{label}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-[28px] leading-none font-bold tracking-tight text-slate-900 tabular-nums">{value ?? 0}</span>
        {sub && <span className="text-[12px] text-slate-500">{sub}</span>}
      </div>
      <div className="mt-2"><Sparkline values={spark} color={color} height={34} /></div>
    </div>
  );
}

function MiniStat({ label, value, testid, warn }) {
  return (
    <span data-testid={testid} className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-full text-[13px] ${warn ? "bg-red-50 text-red-700" : "bg-white clara-soft text-slate-600"}`}>
      {label} <b className="tabular-nums text-slate-900">{value ?? 0}</b>
    </span>
  );
}

function RateBar({ value = 0, color }) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden">
        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${v}%`, background: color }} />
      </div>
      <span className="w-12 text-right text-[12px] font-semibold tabular-nums text-slate-700">{v}%</span>
    </div>
  );
}

function Panel({ title, action, children, testid, className = "" }) {
  return (
    <section data-testid={testid} className={`rounded-[28px] bg-white clara-soft p-6 min-w-0 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function AnalyticsPanel() {
  const [days, setDays] = useState(30);
  const [category, setCategory] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [cats, setCats] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedDay, setSelectedDay] = useState(null);
  const [month, setMonth] = useState(new Date());
  const [hidden, setHidden] = useState(() => new Set());

  const to = format(new Date(), "yyyy-MM-dd");
  const from = format(subDays(new Date(), days - 1), "yyyy-MM-dd");

  useEffect(() => {
    api.get("/categories").then((r) => setCats(r.data)).catch(() => {});
    api.get("/campaigns").then((r) => setCampaigns(r.data)).catch(() => {});
  }, []);
  useEffect(() => {
    setLoading(true);
    const q = `from=${from}&to=${to}${category ? `&category=${category}` : ""}${campaignId ? `&campaign=${campaignId}` : ""}`;
    api.get(`/analytics?${q}`)
      .then((r) => setData(r.data)).catch(() => {}).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, category, campaignId]);

  const t = data?.totals;

  const sendTypeData = useMemo(() => {
    if (!data) return [];
    return Object.entries(data.send_types)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => ({ name: SEND_TYPE_META[k]?.label || k, value: v, color: SEND_TYPE_META[k]?.color || "#CBD5E1" }));
  }, [data]);

  const campaignBars = useMemo(() => (data?.per_campaign || []).slice(0, 8).map((c) => ({
    name: c.name, full: c.name,
    open_rate: c.open_rate, click_rate: c.click_rate, send_type: c.send_type,
  })), [data]);

  // Calendar heatmap
  const { modifiers, modifiersClassNames } = useMemo(() => {
    const byDay = data?.by_day || {};
    const maxSent = Math.max(1, ...Object.values(byDay).map((v) => v.sent || 0));
    const b1 = [], b2 = [], b3 = [];
    Object.entries(byDay).forEach(([d, v]) => {
      const s = v.sent || 0;
      if (!s) return;
      const day = parseISO(d + "T00:00:00");
      const r = s / maxSent;
      (r <= 0.34 ? b1 : r <= 0.67 ? b2 : b3).push(day);
    });
    return {
      modifiers: { heat1: b1, heat2: b2, heat3: b3 },
      modifiersClassNames: {
        heat1: "bg-[#7380b6]/20 text-slate-900 font-semibold rounded-md",
        heat2: "bg-[#7380b6]/50 text-white font-semibold rounded-md",
        heat3: "bg-[#5F6CA6] text-white font-semibold rounded-md",
      },
    };
  }, [data]);

  const dayDetail = selectedDay ? (data?.by_day?.[selectedDay] || { sent: 0, opened: 0, clicked: 0, tests: 0, campaigns: [] }) : null;

  const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const bestTime = useMemo(() => {
    const m = data?.open_times?.matrix;
    if (!m) return { max: 0, best: null };
    let max = 0, best = null;
    for (let w = 0; w < 7; w++) for (let h = 0; h < 24; h++) {
      if (m[w][h] > max) { max = m[w][h]; best = { w, h }; }
    }
    return { max, best };
  }, [data]);
  const fmtHour = (h) => `${String(h).padStart(2, "0")}:00`;

  const series = data?.timeseries || [];
  const spark = (k) => series.map((d) => d[k] || 0);
  const toggle = (k) => setHidden((h) => { const n = new Set(h); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const sendTotal = sendTypeData.reduce((a, e) => a + e.value, 0);
  const growthData = (data?.subscriber_growth || []).map((d) => ({ ...d, unsubscribed: -(d.unsubscribed || 0) }));
  const netGrowth = (data?.subscriber_growth || []).reduce((a, d) => a + (d.added || 0) - (d.unsubscribed || 0), 0);

  return (
    <div className="space-y-6" data-testid="analytics-panel">
      {/* Header, as on every Clara page */}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-0 mr-auto">
          <h1 className="text-[30px] leading-[1.1] font-semibold tracking-[-0.02em] text-slate-900">Analytics</h1>
          <p className="mt-0.5 text-sm text-slate-500">{shortDate(from)} – {shortDate(to)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select data-testid="analytics-campaign-filter" value={campaignId} onChange={(e) => { setCampaignId(e.target.value); setSelectedDay(null); }}
            className="h-11 text-sm rounded-full pl-4 pr-8 bg-white clara-soft border-0 outline-none max-w-[220px] truncate">
            <option value="">All campaigns</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select data-testid="analytics-category-filter" value={category} onChange={(e) => { setCategory(e.target.value); setSelectedDay(null); }}
            className="h-11 text-sm rounded-full pl-4 pr-8 bg-white clara-soft border-0 outline-none">
            <option value="">All tags</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <PageTabs value={days} onChange={(d) => { setDays(d); setSelectedDay(null); }}
            tabs={PRESETS.map((p) => ({ id: p.days, label: p.label, testId: `analytics-range-${p.days}` }))} />
        </div>
      </div>

      {loading && !data ? (
        <div className="space-y-5" role="status" aria-label="Loading" data-testid="analytics-loading">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="rounded-[22px] bg-white clara-soft p-4 space-y-3">
                <Bone className="h-2.5 w-24 rounded-full" />
                <Bone className="h-7 w-16 rounded-lg" />
                <Bone className="h-8 w-full rounded-lg" />
              </div>
            ))}
          </div>
          <div className="rounded-[28px] bg-white clara-soft p-6">
            <Bone className="h-3.5 w-40 rounded-full mb-5" />
            <div className="flex items-end gap-2 h-56">
              {[30, 52, 40, 70, 45, 82, 36, 64, 48, 74, 42, 58, 66, 38].map((h, k) => <Bone key={k} className="flex-1 rounded-t-lg" style={{ height: `${h}%` }} />)}
            </div>
          </div>
          <div className="grid lg:grid-cols-2 gap-5">
            {[0, 1].map((i) => <div key={i} className="rounded-[28px] bg-white clara-soft p-6 space-y-4"><Bone className="h-3.5 w-32 rounded-full" /><Bone className="h-40 w-full rounded-2xl" /></div>)}
          </div>
        </div>
      ) : !data ? (
        <div className="text-center py-16 text-slate-400 text-sm">Couldn't load analytics.</div>
      ) : (
        <>
          {/* KPI cards with a small trend line */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi testid="kpi-emails" label="Emails delivered" value={t.emails_sent} sub={`${t.campaigns_sent ?? 0} campaigns`} spark={spark("sent")} color={SERIES.sent.color} />
            <Kpi testid="kpi-open-rate" label="Open rate" value={`${t.open_rate ?? 0}%`} sub={`${t.opened ?? 0} opens`} spark={spark("opened")} color={SERIES.opened.color} />
            <Kpi testid="kpi-click-rate" label="Click rate" value={`${t.click_rate ?? 0}%`} sub={`${t.clicked ?? 0} clicks`} spark={spark("clicked")} color={SERIES.clicked.color} />
            <Kpi testid="kpi-added" label="New subscribers" value={t.subscribers_added} sub={`${t.unsubscribed ?? 0} left`} spark={(data.subscriber_growth || []).map((d) => d.added || 0)} color="#38bdf8" />
          </div>
          <div className="flex flex-wrap gap-2 -mt-1" data-testid="kpi-small">
            <MiniStat testid="kpi-campaigns" label="Campaigns sent" value={t.campaigns_sent} />
            <MiniStat testid="kpi-unsub" label="Unsubscribed" value={t.unsubscribed} />
            <MiniStat testid="kpi-tests" label="Test sends" value={t.test_sends} />
            <MiniStat testid="kpi-failed" label="Failed" value={t.failed} warn={t.failed > 0} />
          </div>

          {/* Area chart over the full width */}
          <Panel testid="chart-timeseries" title="Sends, opens and clicks"
            action={<LegendChips keys={["sent", "opened", "clicked"]} totals={{ sent: t.emails_sent, opened: t.opened, clicked: t.clicked }} hidden={hidden} onToggle={toggle} />}>
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={series} margin={{ left: -18, right: 6, top: 8, bottom: 0 }}>
                <defs>{["sent", "opened", "clicked"].map((k) => <Gradient key={k} id={`an-${k}`} color={SERIES[k].color} />)}</defs>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={32} />
                <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip />} cursor={{ stroke: "rgba(115,128,182,.35)", strokeWidth: 1 }} />
                {["sent", "opened", "clicked"].map((k) => (
                  <Area key={k} type="monotone" dataKey={k} name={SERIES[k].label} hide={hidden.has(k)} stroke={SERIES[k].color} strokeWidth={2.5}
                    fill={`url(#an-${k})`} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "var(--clara-surface)" }} />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </Panel>

          <div className="grid lg:grid-cols-3 gap-5">
            {/* Send types: donut with the total in the middle */}
            <Panel testid="chart-sendtypes" title="Send types">
              {!sendTypeData.length ? (
                <div className="clara-well text-sm text-slate-500 py-16 text-center">No sends in this period.</div>
              ) : (
                <>
                  <div className="relative">
                    <ResponsiveContainer width="100%" height={190}>
                      <PieChart>
                        <Pie data={sendTypeData} dataKey="value" nameKey="name" innerRadius={62} outerRadius={86} paddingAngle={3} cornerRadius={8} stroke="none">
                          {sendTypeData.map((e, i) => <Cell key={i} fill={e.color} />)}
                        </Pie>
                        <Tooltip content={<ChartTooltip labelFormatter={() => "Send type"} />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-[26px] font-bold leading-none tabular-nums text-slate-900">{sendTotal}</span>
                      <span className="text-[11px] text-slate-500 mt-1">sends</span>
                    </div>
                  </div>
                  <div className="space-y-2.5 mt-3">
                    {sendTypeData.map((e) => {
                      const pct = sendTotal ? Math.round((e.value / sendTotal) * 100) : 0;
                      return (
                        <div key={e.name}>
                          <div className="flex items-center justify-between text-[13px]">
                            <span className="flex items-center gap-2 text-slate-600"><span className="h-2.5 w-2.5 rounded-full" style={{ background: e.color }} /> {e.name}</span>
                            <span className="tabular-nums"><b className="text-slate-900">{e.value}</b> <span className="text-slate-400">· {pct}%</span></span>
                          </div>
                          <div className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: e.color }} /></div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </Panel>

            {/* Open and click rate per campaign: readable bars instead of a cramped chart */}
            <Panel testid="chart-campaign-rates" title="Open and click rate per campaign" className="lg:col-span-2">
              {!campaignBars.length ? (
                <div className="clara-well text-sm text-slate-500 py-16 text-center">No campaigns sent in this period.</div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-4 text-[12px] text-slate-500">
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: SERIES.opened.color }} /> Opened</span>
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: SERIES.clicked.color }} /> Clicked</span>
                  </div>
                  {campaignBars.map((c, i) => (
                    <div key={i} className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)] items-center gap-4" data-testid={`campaign-rate-${i}`}>
                      <span className="text-[13px] font-medium text-slate-800 truncate" title={c.full}>{c.name}</span>
                      <div className="space-y-1.5">
                        <RateBar value={c.open_rate} color={SERIES.opened.color} />
                        <RateBar value={c.click_rate} color={SERIES.clicked.color} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>

          {/* Subscriber growth: new subscribers up, unsubscribes down */}
          {!campaignId && (
            <Panel testid="chart-growth" title="Subscriber growth"
              action={<span className={`text-[13px] font-semibold tabular-nums ${netGrowth >= 0 ? "text-emerald-600" : "text-red-600"}`}>{netGrowth >= 0 ? "+" : ""}{netGrowth} net</span>}>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={growthData} stackOffset="sign" margin={{ left: -18, right: 6, top: 6, bottom: 0 }} barCategoryGap="22%">
                  <defs>
                    <Gradient id="gr-add" color={SERIES.added.color} from={1} to={0.55} />
                    <Gradient id="gr-unsub" color={SERIES.unsubscribed.color} from={0.6} to={1} />
                  </defs>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={32} />
                  <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={(v) => Math.abs(v)} />
                  <ReferenceLine y={0} stroke="rgba(127,137,160,.35)" />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(115,128,182,.08)" }} />
                  <Bar dataKey="added" name="New subscribers" stackId="g" fill="url(#gr-add)" radius={[6, 6, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="unsubscribed" name="Unsubscribed" stackId="g" fill="url(#gr-unsub)" radius={[6, 6, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </Panel>
          )}

          {/* Calendar + day detail */}
          <div className="grid lg:grid-cols-2 gap-5">
            <Panel testid="analytics-calendar" title="Activity calendar" action={<span className="text-xs text-slate-400 flex items-center gap-1">click a day</span>}>
              <div className="flex flex-col items-center">
                <Calendar
                  mode="single"
                  month={month}
                  onMonthChange={setMonth}
                  selected={selectedDay ? parseISO(selectedDay + "T00:00:00") : undefined}
                  onDayClick={(d) => setSelectedDay(format(d, "yyyy-MM-dd"))}
                  modifiers={modifiers}
                  modifiersClassNames={modifiersClassNames}
                />
                <div className="flex items-center gap-3 mt-2 text-[11px] text-slate-400">
                  <span>Less</span>
                  <span className="h-3 w-3 rounded-sm bg-[#7380b6]/20" />
                  <span className="h-3 w-3 rounded-sm bg-[#7380b6]/50" />
                  <span className="h-3 w-3 rounded-sm bg-[#5F6CA6]" />
                  <span>More</span>
                </div>
              </div>
            </Panel>

            <Panel testid="analytics-day-detail" title={selectedDay ? `Activity on ${shortDate(selectedDay)}` : "Day detail"}>
              {!selectedDay ? (
                <div className="clara-well text-sm text-slate-500 py-16 text-center">Select a day in the calendar to see everything that happened that day.</div>
              ) : (
                <>
                  <div className="grid grid-cols-4 gap-2 mb-4">
                    {[
                      { l: "Sent", v: dayDetail.sent, c: "text-[var(--clara-link)]" },
                      { l: "Opened", v: dayDetail.opened, c: "text-emerald-600" },
                      { l: "Clicked", v: dayDetail.clicked, c: "text-amber-600" },
                      { l: "Tests", v: dayDetail.tests, c: "text-sky-600" },
                    ].map((x) => (
                      <div key={x.l} className="clara-well p-2.5 text-center">
                        <div className={`text-lg font-display font-bold ${x.c}`}>{x.v}</div>
                        <div className="text-[11px] text-slate-500">{x.l}</div>
                      </div>
                    ))}
                  </div>
                  {!dayDetail.campaigns.length ? (
                    <div className="text-sm text-slate-400 py-6 text-center">No campaigns delivered on this day.</div>
                  ) : (
                    <div className="space-y-2">
                      {dayDetail.campaigns.map((c) => (
                        <div key={c.id} data-testid={`day-campaign-${c.id}`} className="flex items-center justify-between gap-3 clara-well px-3.5 py-3">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-800 truncate">{c.name}</div>
                            <span className="text-[11px] px-2 py-0.5 rounded-full" style={{ background: (SEND_TYPE_META[c.send_type]?.color || "#CBD5E1") + "22", color: SEND_TYPE_META[c.send_type]?.color || "#64748B" }}>
                              {SEND_TYPE_META[c.send_type]?.label || c.send_type}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 whitespace-nowrap">{c.sent} sent · {c.opened} open · {c.clicked} click</div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </Panel>
          </div>

          {/* Best time to send (opens heatmap) */}
          <Panel testid="chart-besttime" title="Best time to send"
            action={<span className="text-xs text-slate-400 flex items-center gap-1">{data.open_times?.timezone || "UTC"}</span>}>
            {!bestTime.max ? (
              <div className="text-sm text-slate-400 py-10 text-center">No opens tracked yet — once recipients open your emails, we'll show you the best day &amp; hour to send.</div>
            ) : (
              <>
                <p className="text-sm text-slate-600 mb-4">
                  Most opens happen on <b className="text-slate-900">{WEEKDAYS[bestTime.best.w]}</b> around{" "}
                  <b className="text-slate-900">{fmtHour(bestTime.best.h)}</b>. Try scheduling your next campaign then.
                </p>
                <div className="overflow-x-auto">
                  <div className="min-w-[560px]">
                    {/* hour labels */}
                    <div className="flex pl-9">
                      {Array.from({ length: 24 }).map((_, h) => (
                        <div key={h} className="flex-1 text-center text-[9px] text-slate-400">{h % 3 === 0 ? h : ""}</div>
                      ))}
                    </div>
                    {WEEKDAYS.map((wd, w) => (
                      <div key={wd} className="flex items-center mt-1">
                        <div className="w-9 text-[11px] text-slate-500 font-medium shrink-0">{wd}</div>
                        <div className="flex flex-1 gap-[2px]">
                          {Array.from({ length: 24 }).map((_, h) => {
                            const v = data.open_times.matrix[w][h];
                            const isBest = bestTime.best && bestTime.best.w === w && bestTime.best.h === h;
                            const alpha = v ? 0.18 + 0.82 * (v / bestTime.max) : 0;
                            return (
                              <div key={h} title={`${wd} ${fmtHour(h)} · ${v} opens`}
                                data-testid={`heat-${w}-${h}`}
                                className={`flex-1 h-6 rounded-[5px] transition-transform hover:scale-110 ${isBest ? "ring-2 ring-amber-400 ring-offset-1" : ""}`}
                                style={{ background: v ? `rgba(115,128,182,${alpha})` : "var(--clara-raised)" }} />
                            );
                          })}
                        </div>
                      </div>
                    ))}
                    <div className="flex items-center justify-end gap-2 mt-3 text-[11px] text-slate-400">
                      <span>Fewer opens</span>
                      <span className="h-3 w-3 rounded-sm" style={{ background: "rgba(115,128,182,0.2)" }} />
                      <span className="h-3 w-3 rounded-sm" style={{ background: "rgba(115,128,182,0.55)" }} />
                      <span className="h-3 w-3 rounded-sm" style={{ background: "rgba(115,128,182,1)" }} />
                      <span>More opens</span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
