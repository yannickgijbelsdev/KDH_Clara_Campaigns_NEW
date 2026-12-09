import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import AppLayout, { HeaderButton } from "@/components/AppLayout";
import { RateRing, SERIES } from "@/components/charts";
import api, { BG, pollWhileVisible } from "@/lib/api";
import { Send, MailOpen, MousePointerClick, RefreshCw } from "lucide-react";
import LoadingSkeleton from "@/components/LoadingSkeleton";
import SendLog from "@/components/SendLog";
import { useLoadingGate } from "@/lib/useLoadingGate";

const STATUS = {
  sent: "bg-emerald-50 text-emerald-700",
  sending: "bg-amber-50 text-amber-700",
  failed: "bg-red-50 text-red-700",
};

export default function Analytics() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = (background) => api.get(`/campaigns/${id}/stats`, background ? BG : undefined)
    .then((r) => { setData(r.data); setFailed(false); }).catch(() => { if (!background) setFailed(true); });
  const sending = data?.campaign?.status === "sending";
  useEffect(() => { load(false); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Quietly keep the numbers current while you're looking: fast while it's going out, slower after.
  useEffect(() => pollWhileVisible(() => load(true), sending ? 5000 : 30000), [id, sending]); // eslint-disable-line react-hooks/exhaustive-deps
  const showLoader = useLoadingGate(!!data || failed);

  if (showLoader) return <AppLayout title="Analytics"><LoadingSkeleton variant="page" /></AppLayout>;
  if (!data) return (
    <AppLayout title="Analytics">
      <div data-testid="analytics-load-error" className="max-w-md mx-auto text-center rounded-[28px] bg-white clara-soft p-10 mt-6">
        <p className="text-sm text-slate-500 mb-4">Couldn't load analytics. Please try again.</p>
        <button onClick={() => { setFailed(false); load(); }}
          className="inline-flex items-center gap-2 bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium px-5 h-11 rounded-full transition-colors">Retry</button>
      </div>
    </AppLayout>
  );

  const t = data.totals;
  const stages = [
    { key: "sent", label: "Delivered", value: t.sent, pct: 100, color: SERIES.sent.color, icon: Send },
    { key: "opened", label: "Opened", value: t.opened, pct: t.open_rate, color: SERIES.opened.color, icon: MailOpen },
    { key: "clicked", label: "Clicked", value: t.clicked, pct: t.click_rate, color: SERIES.clicked.color, icon: MousePointerClick },
  ];
  const maxClicks = Math.max(1, ...data.top_links.map((l) => l.clicks));

  return (
    <AppLayout title={data.campaign.name} subtitle={data.campaign.subject || "No subject"}
      actions={<>
        {data.campaign.simulated && <span className="h-9 px-3.5 inline-flex items-center rounded-full bg-amber-100 text-amber-800 text-[12px] font-semibold">Simulation mode</span>}
        <HeaderButton onClick={() => navigate("/campaigns")}>Campaigns</HeaderButton>
        <HeaderButton icon={RefreshCw} onClick={load} aria-label="Refresh" />
      </>}>

      <SendLog campaignId={id} onFinished={() => load(true)} />

      <div className="grid lg:grid-cols-3 gap-5 mb-5">
        {/* Funnel: how many recipients made it to each step */}
        <section className="lg:col-span-2 rounded-[28px] bg-white clara-soft p-6" data-testid="campaign-funnel">
          <h2 className="text-[15px] font-semibold text-slate-900 mb-5">From inbox to click</h2>
          <div className="space-y-4">
            {stages.map((st) => (
              <div key={st.key} data-testid={`analytics-stat-${st.label}`}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="flex items-center gap-2.5 text-[13px] text-slate-600">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: st.color }} />
                    {st.label}
                  </span>
                  <span className="tabular-nums text-[13px]"><b className="text-[18px] text-slate-900">{st.value}</b> <span className="text-slate-400">· {st.pct}%</span></span>
                </div>
                <div className="h-3.5 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.max(st.value ? 2 : 0, st.pct)}%`, background: `linear-gradient(90deg, ${st.color}, ${st.color}cc)` }} />
                </div>
              </div>
            ))}
          </div>
          {t.failed > 0 && (
            <p className="mt-5 text-[13px] text-red-600" data-testid="analytics-stat-Failed">{t.failed} could not be delivered.</p>
          )}
        </section>

        <section className="rounded-[28px] bg-white clara-soft p-6 flex flex-col items-center justify-center gap-4">
          <div className="flex items-center gap-5">
            <RateRing value={t.open_rate} color={SERIES.opened.color} label="opened" size={96} />
            <RateRing value={t.click_rate} color={SERIES.clicked.color} label="clicked" size={96} />
          </div>
          <p className="text-[13px] text-slate-500 text-center">Updates by itself while you have this page open.</p>
        </section>
      </div>

      <section className="rounded-[28px] bg-white clara-soft p-6 mb-5">
        <h2 className="text-[15px] font-semibold text-slate-900 mb-4">Most clicked links</h2>
        {!data.top_links.length ? (
          <div className="clara-well py-8 text-center text-sm text-slate-500">No clicks yet.</div>
        ) : (
          <div className="space-y-3">
            {data.top_links.map((l, i) => (
              <div key={i}>
                <div className="flex items-center justify-between gap-3 text-[13px] mb-1">
                  <a href={l.url} target="_blank" rel="noreferrer" className="clara-link hover:underline truncate flex items-center gap-1.5 min-w-0">
                    <span className="truncate">{l.url}</span>
                  </a>
                  <span className="font-semibold tabular-nums text-slate-900">{l.clicks}</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-amber-500" style={{ width: `${(l.clicks / maxClicks) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-[28px] bg-white clara-soft overflow-hidden">
        <div className="px-6 pt-6 pb-3">
          <h2 className="text-[15px] font-semibold text-slate-900">Recipients {!data.recipients_hidden && <span className="text-slate-400 font-normal">· {data.recipients.length}</span>}</h2>
        </div>
        {data.recipients_hidden ? (
          <div className="p-10 text-center text-slate-400 text-sm" data-testid="recipients-hidden">Names and addresses are hidden for your role in this workspace.</div>
        ) : !data.recipients.length ? (
          <div className="p-10 text-center text-slate-400 text-sm">Not sent yet.</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left px-6 py-3 font-medium">Recipient</th>
                <th className="text-left px-6 py-3 font-medium">Status</th>
                <th className="text-center px-6 py-3 font-medium">Opened</th>
                <th className="text-center px-6 py-3 font-medium">Clicked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.recipients.map((r, i) => (
                <tr key={i} data-testid={`recipient-row-${i}`} className="hover:bg-slate-50">
                  <td className="px-6 py-3">
                    <div className="text-slate-800">{r.name}</div>
                    <div className="text-xs text-slate-400">{r.email}</div>
                  </td>
                  <td className="px-6 py-3"><span className={`text-xs px-2 py-0.5 rounded-full capitalize ${STATUS[r.status] || "bg-slate-100 text-slate-600"}`}>{r.status}</span></td>
                  <td className="px-6 py-3 text-center">{r.opened ? <span className="text-emerald-600 font-medium">✓ {r.open_count}×</span> : <span className="text-slate-300">—</span>}</td>
                  <td className="px-6 py-3 text-center">{r.clicked ? <span className="text-amber-600 font-medium">✓ {r.click_count}×</span> : <span className="text-slate-300">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </AppLayout>
  );
}
