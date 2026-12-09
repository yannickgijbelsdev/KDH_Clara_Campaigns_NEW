import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { formatDistanceToNow, format } from "date-fns";
import AppLayout, { PrimaryButton, avatarUrl } from "@/components/AppLayout";
import { Bone } from "@/components/LoadingSkeleton";
import { useAuth } from "@/context/AuthContext";

import api, { formatApiErrorDetail } from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

function ScheduledCountdown({ at }) {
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
      className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 rounded-full px-2.5 py-0.5">
      {label}
    </span>
  );
}

const STATUS = {
  sent: "bg-emerald-50 text-emerald-700 border-emerald-200",
  draft: "bg-slate-100 text-slate-600 border-slate-200",
  sending: "bg-amber-50 text-amber-700 border-amber-200 animate-pulse",
  scheduled: "bg-sky-50 text-sky-700 border-sky-200",
  failed: "bg-rose-50 text-rose-700 border-rose-200",
};

function CampaignThumb({ html, name }) {
  if (!html) {
    return (
      <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-[#7380b6] to-[#5866a0] text-white flex items-center justify-center font-display font-bold text-lg shrink-0">
        {(name || "?").slice(0, 1).toUpperCase()}
      </div>
    );
  }
  return (
    <div data-testid="campaign-thumb" className="h-12 w-12 rounded-2xl overflow-hidden border border-slate-200 bg-[#ffffff] shrink-0 relative">
      <iframe title="preview" srcDoc={html} sandbox="" tabIndex={-1} scrolling="no" aria-hidden="true"
        className="pointer-events-none border-0"
        style={{ width: "600px", height: "600px", transform: "scale(0.08)", transformOrigin: "top left" }} />
    </div>
  );
}

function MiniUser({ user }) {
  const av = user ? avatarUrl(user) : null;
  return (
    <span className="inline-flex items-center gap-1.5">
      {av ? (
        <img src={av} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }}
          className="h-5 w-5 rounded-full object-cover ring-1 ring-slate-200" />
      ) : (
        <span className="h-5 w-5 rounded-full bg-[#7380b6]/15 text-[var(--clara-link)] text-[10px] font-semibold flex items-center justify-center">
          {(user?.name || "?").slice(0, 1).toUpperCase()}
        </span>
      )}
      <span className="text-slate-600 font-medium">{user?.name || "Unknown"}</span>
    </span>
  );
}

const relTime = (iso) => { try { return formatDistanceToNow(new Date(iso), { addSuffix: true }); } catch { return ""; } };
const absDate = (iso) => { try { return format(new Date(iso), "d MMM yyyy"); } catch { return ""; } };

export default function Campaigns() {
  const [items, setItems] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { can } = useAuth();

  const load = () => api.get("/campaigns").then((r) => setItems(r.data)).catch(() => {}).finally(() => setLoaded(true));
  useEffect(() => { load(); }, []);

  const remove = async (id, e) => {
    e.stopPropagation();
    if (!(await confirm({ title: "Delete campaign?", message: "This permanently removes the campaign and its stats.", confirmText: "Delete" }))) return;
    try {
      await api.delete(`/campaigns/${id}`);
      toast.success("Campaign deleted");
      load();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };

  const unschedule = async (id, e) => {
    e.stopPropagation();
    if (!(await confirm({ title: "Cancel schedule?", message: "This campaign will move back to Draft and won't be sent automatically.", confirmText: "Cancel schedule" }))) return;
    try {
      await api.post(`/campaigns/${id}/unschedule`);
      toast.success("Schedule cancelled — moved back to Draft");
      load();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };

  return (
    <AppLayout title="Campaigns" subtitle={loaded ? `${items.length} campaign(s)` : " "}
      actions={can("drafts") ? <PrimaryButton testid="new-campaign-btn" onClick={() => navigate("/campaigns/new")}>New campaign</PrimaryButton> : null}>
      {!loaded ? (
        <div className="grid gap-3" role="status" aria-label="Loading" data-testid="campaigns-loading">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-[28px] bg-white clara-soft p-4 flex items-center gap-4">
              <Bone className="w-12 h-12 rounded-2xl shrink-0" />
              <div className="flex-1 min-w-0 space-y-2.5">
                <Bone className="h-3.5 rounded-full" style={{ width: `${[46, 58, 38, 52][i]}%` }} />
                <Bone className="h-2.5 rounded-full" style={{ width: `${[30, 36, 26, 33][i]}%` }} />
              </div>
              <Bone className="hidden sm:block w-24 h-8 rounded-full" />
              <Bone className="hidden sm:block w-16 h-8 rounded-full" />
            </div>
          ))}
        </div>
      ) : !items.length ? (
        <div className="bg-white rounded-xl border border-slate-200 p-16 text-center text-slate-400">
          <p className="text-sm mb-4">No campaigns created yet.</p>
          {can("drafts") && <button onClick={() => navigate("/campaigns/new")} className="bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium px-4 py-2 rounded-full">
            Create your first newsletter
          </button>}
        </div>
      ) : (
        <div className="grid gap-3">
          {items.map((c, i) => (
            <motion.div key={c.id} data-testid={`campaign-card-${c.id}`}
              initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
              className="rounded-[28px] bg-white clara-soft clara-hover clara-trans p-4 flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
              <div className="flex items-center gap-4 min-w-0 flex-1 w-full">
              <CampaignThumb html={c.html} name={c.name} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-[15px] font-semibold text-slate-900 truncate">{c.name}</h3>
                  <span className={`text-xs px-2.5 py-0.5 rounded-full border capitalize ${STATUS[c.status] || STATUS.draft}`}>{c.status}</span>
                </div>
                <p className="text-sm text-slate-500 mt-0.5 truncate">{c.subject || "No subject"}</p>
                {c.status === "scheduled" ? (
                  <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                    <ScheduledCountdown at={c.scheduled_at} />
                    {c.scheduled_at && <span className="text-xs text-slate-400">{new Date(c.scheduled_at).toLocaleString()}</span>}
                  </div>
                ) : (
                  <div className="flex gap-4 mt-1.5 text-xs text-slate-400">
                    <span>{c.stats?.sent || 0} sent</span>
                    <span>{c.stats?.opened || 0} opened</span>
                    <span>{c.stats?.clicked || 0} clicked</span>
                  </div>
                )}
                <div data-testid={`campaign-byline-${c.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-slate-400">
                  {c.creator && (
                    <span className="flex flex-wrap items-center gap-1.5">
                      Created by <MiniUser user={c.creator} />
                      {c.created_at && <span className="text-slate-400">· {absDate(c.created_at)}</span>}
                    </span>
                  )}
                  {c.editor && (
                    <span className="flex flex-wrap items-center gap-1.5">
                      Last edited by <MiniUser user={c.editor} />
                      {c.updated_at && <span className="text-slate-400">· {relTime(c.updated_at)}</span>}
                    </span>
                  )}
                </div>
              </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap w-full sm:w-auto justify-end">
                {c.status === "scheduled" && can("send") && (
                  <button data-testid={`unschedule-${c.id}`} onClick={(e) => unschedule(c.id, e)}
                    className="inline-flex items-center gap-1.5 text-sm px-3.5 py-1.5 border border-sky-200 bg-sky-50 text-sky-700 rounded-full hover:bg-sky-100 transition-colors">
                    Cancel schedule
                  </button>
                )}
                <button data-testid={`analytics-${c.id}`} onClick={() => navigate(`/campaigns/${c.id}/analytics`)}
                  className={`inline-flex items-center gap-1.5 text-sm px-3.5 py-1.5 border rounded-full transition-colors ${c.status === "sending" ? "border-[#7380b6] bg-[#7380b6]/10 text-[var(--clara-link)] font-medium" : "border-slate-200 hover:bg-slate-50 text-slate-700"}`}>
                  {c.status === "sending" && <span className="w-2 h-2 rounded-full bg-[#7380b6] animate-pulse" />}
                  {c.status === "sending" ? "Follow live" : "Analytics"}
                </button>
                <button data-testid={`edit-${c.id}`} onClick={() => navigate(`/campaigns/${c.id}`)}
                  className="inline-flex items-center gap-1.5 text-sm px-3.5 py-1.5 border border-slate-200 rounded-full hover:bg-slate-50 text-slate-700 transition-colors">
                  {can("edit") ? "Edit" : "View"}
                </button>
                {can("delete") && <button data-testid={`delete-${c.id}`} onClick={(e) => remove(c.id, e)}
                  className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-full transition-colors" title="Delete">
                  <Trash2 className="h-[18px] w-[18px]" />
                </button>}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </AppLayout>
  );
}
