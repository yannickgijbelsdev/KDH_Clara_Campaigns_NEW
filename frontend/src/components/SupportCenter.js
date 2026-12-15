import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { ChevronRight, Loader2, Paperclip, Send, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { startTour } from "@/lib/useTour";
import { getTheme } from "@/lib/theme";
import api, { formatApiErrorDetail, BG, pollWhileVisible } from "@/lib/api";

/*
 * Help → Koodh Support, the same panel as Clara's. Tickets go to Clara's
 * Koodh Support queue through this server; staff answer them in Clara and
 * the reply shows up here (and by email).
 */

const STATUS = {
  open: { label: "Open", cls: "bg-sky-100 text-sky-700" },
  searching: { label: "Looking into it", cls: "bg-amber-100 text-amber-800" },
  waiting: { label: "Waiting for you", cls: "bg-violet-100 text-violet-700" },
  solved: { label: "Solved", cls: "bg-emerald-100 text-emerald-700" },
  closed: { label: "Closed", cls: "bg-slate-100 text-slate-600" },
};

function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/** Open the panel from anywhere (for example the Help menu or an error toast). */
export function openSupport(detail = {}) {
  window.dispatchEvent(new CustomEvent("clara-support", { detail }));
}

// ── Screen recording (same as Clara's) ───────────────────────────────────

const MAX_SECONDS = 300;
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function useRecorder() {
  const [state, setState] = useState("idle"); // idle | recording | done
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState(null);
  const rec = useRef(null);
  const timer = useRef(null);

  const stop = useCallback(() => {
    if (rec.current && rec.current.state !== "inactive") rec.current.stop();
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) {
      toast.error("This browser cannot record the screen");
      return false;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: "browser", frameRate: 15 },
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: "include",
        surfaceSwitching: "exclude",
      });
    } catch {
      return false; // the share dialog was closed
    }
    const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"].find((t) => window.MediaRecorder.isTypeSupported?.(t));
    const chunks = [];
    const r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 1_000_000 });
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(timer.current);
      setBlob(new Blob(chunks, { type: (type || "video/webm").split(";")[0] }));
      setState("done");
    };
    stream.getVideoTracks()[0].addEventListener("ended", () => r.state !== "inactive" && r.stop());
    rec.current = r;
    r.start(1000);
    setSeconds(0);
    setBlob(null);
    setState("recording");
    timer.current = setInterval(() => setSeconds((s) => {
      if (s + 1 >= MAX_SECONDS && r.state !== "inactive") r.stop();
      return s + 1;
    }), 1000);
    return true;
  }, []);

  const discard = useCallback(() => { setBlob(null); setState("idle"); setSeconds(0); }, []);
  return { state, seconds, blob, start, stop, discard };
}

async function uploadFile(ticketId, blob, kind, text) {
  const form = new FormData();
  const ext = kind === "recording" ? (blob.type.includes("mp4") ? "mp4" : "webm") : (blob.type.split("/")[1] || "png");
  form.append("file", blob, `${kind}.${ext}`);
  form.append("kind", kind);
  form.append("text", text || "");
  const { data } = await api.post(`/support/tickets/${ticketId}/files`, form, { timeout: 180000 });
  return data;
}

/** Files come through our own server with the session cookie, so load them as blobs. */
function Attachment({ ticketId, a }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let made = null;
    api.get(`/support/tickets/${ticketId}/files/${a.id}`, { responseType: "blob" })
      .then(({ data }) => { if (!alive) return; made = URL.createObjectURL(data); setUrl(made); })
      .catch(() => alive && setFailed(true));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [ticketId, a.id]);
  const video = a.is_recording || (a.content_type || "").startsWith("video/");
  if (failed) return <p className="mt-2 text-[11px] opacity-70">{video ? "The recording" : "The picture"} couldn't be loaded.</p>;
  if (!url) return <div className={`mt-2 rounded-xl bg-black/10 animate-pulse ${video ? "h-32 w-56" : "h-24 w-32"}`} />;
  return video
    ? <video src={url} controls className="mt-2 rounded-xl max-h-48 w-full bg-black" data-testid="support-attachment-video" />
    : <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="" className="mt-2 rounded-xl max-h-48" /></a>;
}

function Skeleton() {
  return (
    <div className="space-y-2 py-2">
      {[0, 1, 2].map((i) => <div key={i} className="clara-skel h-12 rounded-2xl" />)}
    </div>
  );
}

function Home({ onNew, onOpen, onTour, onLive, status }) {
  const [tickets, setTickets] = useState(null);
  useEffect(() => {
    api.get("/support/tickets").then(({ data }) => setTickets(data.tickets || [])).catch(() => setTickets([]));
  }, []);
  return (
    <div className="flex-1 overflow-y-auto px-6 py-5">
      <button type="button" onClick={onNew} data-testid="support-new"
        className="w-full rounded-[22px] bg-[#7380b6] hover:bg-[#5f6ca3] text-white p-5 text-left flex items-center gap-4 transition-colors">
        <span className="flex-1">
          <span className="block text-[15px] font-semibold">Report a problem or ask a question</span>
          <span className="block text-xs text-white/80">Goes straight to Koodh Support. Takes a minute.</span>
        </span>
        <ChevronRight className="w-5 h-5 opacity-80" />
      </button>
      {status?.live && (
        <button type="button" onClick={onLive} data-testid="support-live"
          className="mt-3 w-full rounded-2xl border border-slate-200 px-4 py-3 text-left flex items-center gap-3 hover:bg-slate-50">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium text-slate-900">Chat or call Koodh Support</span>
            <span className="block text-[11px] text-slate-500">Talk to someone now, right here in the browser</span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      )}
      <button type="button" onClick={onTour} data-testid="support-tour"
        className="mt-3 w-full rounded-2xl border border-slate-200 px-4 py-3 text-left flex items-center gap-3 hover:bg-slate-50">
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-slate-900">Take the tour of this page</span>
          <span className="block text-[11px] text-slate-500">A short walk through what's on screen</span>
        </span>
        <ChevronRight className="w-4 h-4 text-slate-400" />
      </button>
      {status && !status.enabled && (
        <p className="mt-3 text-xs text-slate-500">Support tickets aren't connected yet. Email <a className="clara-link" href={`mailto:${status.email}`}>{status.email}</a> in the meantime.</p>
      )}

      <div className="mt-6 text-[11px] font-semibold text-slate-400">YOUR TICKETS</div>
      {tickets === null ? <Skeleton /> : !tickets.length ? (
        <p className="mt-3 text-sm text-slate-500">No tickets yet. When something doesn't work, tell us here.</p>
      ) : (
        <div className="mt-2 space-y-1">
          {tickets.map((t) => {
            const st = STATUS[t.status] || STATUS.open;
            return (
              <button key={t.id} type="button" onClick={() => onOpen(t.id)} data-testid={`support-ticket-${t.id}`}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-2xl hover:bg-slate-50 text-left">
                <span className={`w-2 h-2 rounded-full shrink-0 ${t.has_unread_user ? "bg-[#7380b6]" : "bg-transparent"}`} />
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm truncate ${t.has_unread_user ? "font-semibold text-slate-900" : "text-slate-800"}`}>{t.subject}</span>
                  <span className="block text-[11px] text-slate-500">Updated {timeAgo(t.updated_at)}</span>
                </span>
                <span className={`shrink-0 h-6 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center ${st.cls}`}>{st.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NewTicket({ onBack, onDone, recorder, onRecord }) {
  const { activeCompany } = useAuth();
  const location = useLocation();
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState("");
  const [sending, setSending] = useState(false);
  const videoUrl = useMemo(() => (recorder.blob ? URL.createObjectURL(recorder.blob) : null), [recorder.blob]);
  useEffect(() => () => videoUrl && URL.revokeObjectURL(videoUrl), [videoUrl]);

  const send = async () => {
    if (subject.trim().length < 3 || description.trim().length < 3) {
      toast.error("Give your question a title and a short description.");
      return;
    }
    setSending(true);
    try {
      const { data } = await api.post("/support/tickets", {
        subject: subject.trim(), description: description.trim(), steps_tried: steps.trim(),
        page_url: window.location.origin + location.pathname, workspace_id: activeCompany,
        environment: {
          app: "Clara Campaigns", browser: navigator.userAgent, language: navigator.language,
          screen: `${window.screen.width}×${window.screen.height}`, theme: getTheme(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      });
      if (recorder.blob) {
        try {
          await uploadFile(data.id, recorder.blob, "recording", `Screen recording (${mmss(recorder.seconds)})`);
        } catch (e) {
          toast.error(formatApiErrorDetail(e.response?.data?.detail) || "The ticket was sent, but the recording could not be uploaded");
        }
        recorder.discard();
      }
      toast.success("Sent to Koodh Support", { description: "You'll get the answer here and by email." });
      onDone(data.id);
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Couldn't send it. Try again.");
    } finally {
      setSending(false);
    }
  };

  const field = "mt-1 w-full px-4 rounded-xl border border-slate-200 text-sm";
  return (
    <>
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900">Back</button>
        <label className="block">
          <span className="text-xs font-medium text-slate-600">Title</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={160} autoFocus data-testid="support-subject"
            placeholder="E.g. My newsletter stays on 'sending'" className={`${field} h-11`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-600">What were you trying to do?</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={5} maxLength={10000} data-testid="support-description"
            placeholder="Tell us what you clicked and what you expected to happen." className={`${field} py-3 resize-none`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-600">What did you already try? <span className="text-slate-400">(optional)</span></span>
          <textarea value={steps} onChange={(e) => setSteps(e.target.value)} rows={2} maxLength={4000}
            className={`${field} py-3 resize-none`} />
        </label>
        {recorder.blob ? (
          <div className="rounded-2xl border border-slate-200 overflow-hidden" data-testid="support-recording-preview">
            <video src={videoUrl} controls className="w-full max-h-48 bg-black" />
            <div className="flex items-center gap-3 px-4 py-2.5">
              <span className="text-xs text-slate-700">Recording · {mmss(recorder.seconds)} · {(recorder.blob.size / 1048576).toFixed(1)} MB</span>
              <button type="button" onClick={onRecord} className="ml-auto text-xs text-slate-600 hover:text-slate-900">Again</button>
              <button type="button" onClick={recorder.discard} className="text-xs text-red-600 hover:text-red-700">Remove</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={onRecord} data-testid="support-record"
            className="w-full rounded-2xl border border-dashed border-[#7380b6]/50 bg-[#7380b6]/5 hover:bg-[#7380b6]/10 px-4 py-4 text-left">
            <span className="block text-sm font-medium text-slate-900">Record your screen</span>
            <span className="block text-xs text-slate-500">Record this tab while you repeat the steps (up to 5 minutes)</span>
          </button>
        )}
        <p className="text-[11px] text-slate-500">Koodh Support also sees this page, your workspace and your browser, so they can help faster. No passwords or contacts are sent.</p>
      </div>
      <div className="px-6 py-4 border-t border-slate-100">
        <button type="button" onClick={send} disabled={sending} data-testid="support-send"
          className="w-full h-11 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60">
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {sending && recorder.blob ? "Uploading the recording…" : "Send to Koodh Support"}
        </button>
      </div>
    </>
  );
}

function TicketView({ id, onBack }) {
  const [ticket, setTicket] = useState(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const end = useRef(null);
  const fileRef = useRef(null);

  const load = useCallback((background) => api.get(`/support/tickets/${id}`, background ? BG : undefined).then(({ data }) => setTicket(data)).catch((e) => {
    if (background) return;
    toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Couldn't open this ticket");
    onBack();
  }), [id, onBack]);
  useEffect(() => { load(false); return pollWhileVisible(() => load(true), 20000); }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [ticket?.messages?.length]);

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    try {
      const { data } = await api.post(`/support/tickets/${id}/messages`, { text: text.trim() });
      setTicket(data);
      setText("");
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Couldn't send your reply");
    } finally {
      setSending(false);
    }
  };

  const attach = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!f.type.startsWith("image/")) { toast.error("Attach a picture (PNG, JPG, WebP or GIF)."); return; }
    if (f.size > 5 * 1048576) { toast.error("That picture is too large (max 5 MB)."); return; }
    setSending(true);
    try {
      setTicket(await uploadFile(id, f, "image", text.trim()));
      setText("");
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail) || "Couldn't add the picture");
    } finally {
      setSending(false);
    }
  };

  if (!ticket) return <div className="px-6"><Skeleton /></div>;
  const st = STATUS[ticket.status] || STATUS.open;
  return (
    <>
      <div className="px-6 pt-1 pb-3 border-b border-slate-100">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900">All tickets</button>
        <div className="mt-2 flex items-start gap-2">
          <h3 className="text-base font-semibold text-slate-900 flex-1">{ticket.subject}</h3>
          <span className={`shrink-0 h-6 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center ${st.cls}`}>{st.label}</span>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3" data-testid="support-messages">
        {(ticket.messages || []).map((m) => {
          const mine = m.sender_role !== "admin";
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${mine ? "bg-[#7380b6] text-white rounded-br-md" : "bg-slate-100 text-slate-900 rounded-bl-md"}`}>
                {!mine && <p className="text-[11px] font-semibold text-[#5f6ca3] mb-0.5">{m.sender_name} · Koodh Support</p>}
                <p className="text-[13.5px] whitespace-pre-wrap break-words">{m.text}</p>
                {(m.attachments || []).map((a) => <Attachment key={a.id} ticketId={id} a={a} />)}
                <p className={`mt-1 text-[10px] ${mine ? "text-white/70" : "text-slate-400"}`}>{timeAgo(m.created_at)}</p>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {ticket.status === "closed" ? (
        <p className="px-6 py-4 border-t border-slate-100 text-xs text-slate-500">This ticket is closed. Open a new one if you still need help.</p>
      ) : (
        <div className="px-4 py-3 border-t border-slate-100 flex items-end gap-2">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={sending} title="Attach a picture" aria-label="Attach a picture"
            className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 shrink-0" data-testid="support-attach">
            <Paperclip className="w-4 h-4" />
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={attach} />
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="Write a reply…" data-testid="support-reply"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            className="flex-1 min-h-10 max-h-32 px-4 py-2.5 rounded-2xl border border-slate-200 text-sm resize-none" />
          <button type="button" onClick={send} disabled={sending || !text.trim()} aria-label="Send"
            className="w-10 h-10 rounded-full bg-[#7380b6] text-white flex items-center justify-center shrink-0 disabled:opacity-40">
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
      )}
    </>
  );
}

/** The Help button in the top bar, with a dot when Koodh Support answered. */
// Live chat and calls happen in Noxdock's widget; this page only hands it a short-lived token for the signed-in person
function LiveSupport({ onBack }) {
  const { activeCompany } = useAuth();
  const frame = useRef(null);
  const [src, setSrc] = useState(null);
  const [origin, setOrigin] = useState("");
  const [failed, setFailed] = useState(false);
  const fetchToken = useCallback(async () => {
    const [st, tk] = await Promise.all([
      api.get("/noxdock/status"),
      api.get("/noxdock/widget-token", { params: { workspace_id: activeCompany || undefined, page_url: window.location.href } }),
    ]);
    return { url: st.data.widget_url, token: tk.data.token };
  }, [activeCompany]);
  useEffect(() => {
    fetchToken().then(({ url, token }) => { setOrigin(new URL(url).origin); setSrc(`${url}#token=${encodeURIComponent(token)}`); }).catch(() => setFailed(true));
  }, [fetchToken]);
  useEffect(() => {
    const onMsg = (e) => {
      if (!origin || e.origin !== origin || e.data?.type !== "noxdock:need-token") return;
      fetchToken().then(({ token }) => frame.current?.contentWindow?.postMessage({ type: "noxdock:token", token }, origin)).catch(() => {});
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [origin, fetchToken]);
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="px-6 pt-3 pb-1"><button type="button" onClick={onBack} className="text-[13px] text-slate-500 hover:text-slate-900">← Back</button></div>
      {failed ? <p className="px-6 py-4 text-sm text-slate-500">Live support is not reachable right now. Report the problem instead — we answer as soon as possible.</p>
        : !src ? <div className="px-6 py-4"><Skeleton /></div>
          : <iframe ref={frame} title="Koodh Support" src={src} allow="microphone; autoplay" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerPolicy="no-referrer" className="flex-1 w-full border-0" data-testid="support-live-frame" />}
    </div>
  );
}

export function HelpButton() {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const load = () => api.get("/support/status", BG).then(({ data }) => setUnread(data.unread || 0)).catch(() => {});
    load();
    const stop = pollWhileVisible(load, 120000);
    window.addEventListener("clara-support-read", load);
    return () => { stop(); window.removeEventListener("clara-support-read", load); };
  }, []);
  return (
    <button type="button" onClick={() => openSupport()} data-testid="help-tour-btn"
      className="relative h-12 px-4 rounded-full bg-white clara-soft text-sm font-medium text-slate-700 hover:text-slate-900 transition-all hover:scale-105">
      Help
      {unread > 0 && <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#7380b6] ring-2 ring-white" data-testid="help-unread" />}
    </button>
  );
}

export default function SupportCenter() {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ name: "home" });
  const [status, setStatus] = useState(null);
  const recorder = useRecorder();

  const record = async () => {
    setOpen(false);
    const ok = await recorder.start();
    if (!ok) setOpen(true);
  };

  useEffect(() => {
    if (recorder.state === "done") { setView((v) => (v.name === "new" ? v : { name: "new" })); setOpen(true); }
  }, [recorder.state]);

  useEffect(() => {
    const onOpen = (e) => {
      const d = e.detail || {};
      setView(d.ticketId ? { name: "ticket", id: d.ticketId } : d.new ? { name: "new" } : { name: "home" });
      setOpen(true);
      api.get("/support/status").then(({ data }) => setStatus(data)).catch(() => {});
    };
    window.addEventListener("clara-support", onOpen);
    return () => window.removeEventListener("clara-support", onOpen);
  }, []);

  useEffect(() => {
    if (!open) window.dispatchEvent(new Event("clara-support-read"));
  }, [open]);

  const tour = () => {
    setOpen(false);
    setTimeout(() => { if (!startTour(location.pathname)) toast.info("No tour for this page yet."); }, 250);
  };

  return createPortal(
    <>
    <AnimatePresence>
      {recorder.state === "recording" && (
        <motion.div initial={{ x: "-50%", y: 30, opacity: 0 }} animate={{ x: "-50%", y: 0, opacity: 1 }} exit={{ x: "-50%", y: 30, opacity: 0 }}
          className="fixed z-[170] bottom-6 left-1/2 flex items-center gap-3 pl-4 pr-2 py-2 rounded-full bg-[#18181b] text-white shadow-2xl"
          data-testid="recording-bar">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
          <span className="text-sm font-medium tabular-nums">{mmss(recorder.seconds)}</span>
          <span className="text-xs text-white/60 hidden sm:inline">Recording — repeat the steps that go wrong</span>
          <button type="button" onClick={recorder.stop} data-testid="recording-stop"
            className="h-9 px-4 rounded-full bg-[#ffffff] text-[#18181b] text-sm font-medium">Stop</button>
        </motion.div>
      )}
    </AnimatePresence>
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-[160] bg-black/20" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)} />
          <motion.aside initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 34 }}
            className="fixed z-[161] top-3 bottom-3 right-3 w-[calc(100vw-24px)] sm:w-[460px] bg-white rounded-[28px] clara-soft shadow-[0_30px_80px_rgba(16,24,40,0.25)] flex flex-col overflow-hidden"
            data-testid="support-panel">
            <div className="flex items-center gap-3 px-6 pt-5 pb-3">
              <div className="flex-1">
                <h2 className="text-base font-semibold text-slate-900">Koodh Support</h2>
                <p className="text-[11px] text-slate-500">We usually reply within one working day</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close"
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100"><X className="w-4 h-4" /></button>
            </div>
            {view.name === "home" && <Home status={status} onTour={tour} onLive={() => setView({ name: "live" })} onNew={() => setView({ name: "new" })} onOpen={(id) => setView({ name: "ticket", id })} />}
            {view.name === "new" && <NewTicket recorder={recorder} onRecord={record} onBack={() => setView({ name: "home" })} onDone={(id) => setView({ name: "ticket", id })} />}
            {view.name === "ticket" && <TicketView id={view.id} onBack={() => setView({ name: "home" })} />}
            {view.name === "live" && <LiveSupport onBack={() => setView({ name: "home" })} />}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
    </>,
    document.body,
  );
}
