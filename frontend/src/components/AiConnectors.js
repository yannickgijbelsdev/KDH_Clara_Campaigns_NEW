import { useEffect, useState } from "react";
import { format, formatDistanceToNow, parseISO } from "date-fns";
import { toast } from "sonner";
import { Check, Copy, Loader2, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ConfirmDialog";
import api, { formatApiErrorDetail } from "@/lib/api";
import { Bone } from "@/components/LoadingSkeleton";

/*
 * Personal AI connector (MCP), the same as in Clara: each person connects
 * their own Claude, ChatGPT or other MCP app, decides per connector what it
 * may do and in which workspaces, and can switch it off at any moment.
 */

const LIFETIMES = [[30, "30 days"], [90, "90 days"], [365, "1 year"]];

const expiryLabel = (iso) => {
  if (!iso) return null;
  const at = parseISO(iso);
  return at < new Date() ? "expired" : `works until ${format(at, "d MMM yyyy")}`;
};

const CLIENTS = [
  {
    id: "claude", label: "Claude",
    steps: [
      "Open claude.ai (or the Claude desktop app) and go to Customize → Connectors.",
      "Click + and choose Add custom connector.",
      "Name it \"Clara Campaigns\", paste your connector URL and click Add.",
      "Start a chat and ask something like \"Write a draft newsletter about our winter offer\".",
    ],
    note: "On the Free plan you can add one custom connector.",
  },
  {
    id: "chatgpt", label: "ChatGPT",
    steps: [
      "Open ChatGPT on the web and go to Plugins.",
      "Click + and choose Add custom MCP server.",
      "Name it \"Clara Campaigns\" and paste your connector URL.",
      "Turn it on in a chat and ask away.",
    ],
    note: "Custom MCP servers depend on your ChatGPT plan and workspace settings.",
  },
  {
    id: "code", label: "Claude Code",
    command: ({ endpoint, token }) => `claude mcp add --transport http clara-campaigns "${endpoint}" --header "Authorization: Bearer ${token}"`,
    steps: ["Run this in a terminal:", "Then start Claude Code and type /mcp to check that Clara Campaigns is connected."],
  },
  {
    id: "other", label: "Other apps",
    config: ({ endpoint, token }) => JSON.stringify({ mcpServers: { "clara-campaigns": { url: endpoint, headers: { Authorization: `Bearer ${token}` } } } }, null, 2),
    steps: [
      "Cursor, Windsurf, VS Code and most other MCP apps accept a server address with a header.",
      "Add Clara Campaigns to the app's MCP settings, for example:",
    ],
    note: "The key goes in a header, so it stays out of URLs and server logs. Only use the link if the app can't set headers.",
  },
];

function CopyField({ value, multiline = false }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="relative rounded-2xl bg-slate-50 border border-slate-200">
      {multiline
        ? <pre className="text-xs text-slate-800 p-3 pr-12 overflow-x-auto font-mono">{value}</pre>
        : <div className="text-xs text-slate-800 px-3 h-11 pr-12 flex items-center truncate font-mono">{value}</div>}
      <button type="button" onClick={copy} aria-label="Copy"
        className="absolute right-2 top-2 w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-white">
        {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
      </button>
    </div>
  );
}

function Segmented({ items, value, onChange, label }) {
  return (
    <div className="flex flex-wrap gap-1 p-1 rounded-full bg-slate-100 w-fit" role="radiogroup" aria-label={label}>
      {items.map(([id, text]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)}
          className={`h-8 px-3 rounded-full text-sm ${value === id ? "bg-white text-slate-900 clara-soft" : "text-slate-500 hover:text-slate-800"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

function Instructions({ connector }) {
  const [client, setClient] = useState("claude");
  const c = CLIENTS.find((x) => x.id === client);
  return (
    <div>
      <div className="mb-4"><Segmented items={CLIENTS.map((x) => [x.id, x.label])} value={client} onChange={setClient} label="App" /></div>
      <ol className="space-y-3">
        {c.steps.map((s, i) => (
          <li key={i} className="flex gap-3 text-sm text-slate-700">
            <span className="w-6 h-6 shrink-0 rounded-full bg-[#7380b6]/10 text-[#5f6ca3] text-xs font-medium flex items-center justify-center">{i + 1}</span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      {c.command && <div className="mt-3"><CopyField value={c.command(connector)} multiline /></div>}
      {c.config && <div className="mt-3"><CopyField value={c.config(connector)} multiline /></div>}
      {c.note && <p className="text-xs text-slate-400 mt-3">{c.note}</p>}
    </div>
  );
}

const SCOPE_INFO = {
  read: { label: "Read", hint: "Workspaces, newsletters and their results. Needed for everything else." },
  contacts: { label: "Contacts", hint: "Names and email addresses of your contacts" },
  drafts: { label: "Save drafts", hint: "New newsletters, never sent by themselves" },
  edit: { label: "Edit newsletters", hint: "Change name, subject, title or text of unsent newsletters" },
  send: { label: "Send", hint: "Test emails, send or schedule newsletters to your contacts" },
  delete: { label: "Delete", hint: "Remove newsletters and their statistics for good" },
};
const SCOPE_ORDER = ["read", "contacts", "drafts", "edit", "send", "delete"];
const RISKY = new Set(["send", "delete"]);
export const DEFAULT_SCOPES = ["read", "drafts"]; // only how older connectors without chosen rights behave

/** What a connector may do, and in which workspaces. Your role in each workspace still limits it. */
function Rights({ scopes, setScopes, workspaces, setWorkspaces }) {
  const [all, setAll] = useState(null);
  useEffect(() => {
    api.get("/mcp/workspaces").then(({ data }) => setAll(data.workspaces || [])).catch(() => setAll([]));
  }, []);
  const others = scopes.filter((x) => x !== "read");
  const toggle = (id) => {
    if (id === "read") {
      if (others.length) return; // the other rights need reading
      setScopes(scopes.includes("read") ? [] : ["read"]);
      return;
    }
    const next = scopes.includes(id) ? scopes.filter((x) => x !== id) : [...scopes, id];
    setScopes(next.some((x) => x !== "read") && !next.includes("read") ? ["read", ...next] : next);
  };
  const toggleWs = (id) => setWorkspaces(workspaces.includes(id) ? workspaces.filter((x) => x !== id) : [...workspaces, id]);
  // Workspaces this connector would reach, and where your role keeps a right off.
  const reach = (all || []).filter((w) => !workspaces.length || workspaces.includes(w.id));
  const blockedIn = (id) => reach.filter((w) => !(w.allows || []).includes(id));

  return (
    <div data-testid="mcp-rights">
      <p className="text-sm text-slate-700">What may it do? <span className="text-slate-400">Choose at least one.</span></p>
      <div className="mt-2 space-y-1.5">
        {SCOPE_ORDER.map((id) => {
          const on = scopes.includes(id);
          const risky = RISKY.has(id) && on;
          const locked = id === "read" && others.length > 0;
          const blocked = on ? blockedIn(id) : [];
          return (
            <button key={id} type="button" onClick={() => toggle(id)} aria-pressed={on} data-testid={`mcp-scope-${id}`}
              className={`w-full flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-colors ${
                risky ? "border-red-300 bg-red-50/60" : on ? "border-[#7380b6]/40 bg-[#7380b6]/[0.06]" : "border-slate-200 hover:bg-slate-50"} ${locked ? "cursor-default" : ""}`}>
              <span className={`w-5 h-5 shrink-0 rounded-full flex items-center justify-center ${on ? (risky ? "bg-red-500 text-white" : "bg-[#7380b6] text-white") : "border border-slate-300"}`}>
                {on && <Check className="w-3 h-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-slate-900">{SCOPE_INFO[id].label}{locked && <span className="text-xs text-slate-400"> · needed for the rights below</span>}</span>
                <span className="block text-xs text-slate-500">{SCOPE_INFO[id].hint}</span>
                {blocked.length > 0 && (
                  <span className="block text-xs text-amber-700 mt-0.5" data-testid={`mcp-scope-blocked-${id}`}>
                    Not in {blocked.map((w) => `${w.name} (${w.role_label})`).join(", ")}: your role there doesn't allow it.
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-slate-400">Sending always asks the AI app to get your confirmation first. Your licence and send limits still apply.</p>

      <p className="mt-5 text-sm text-slate-700">In which workspaces?</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" onClick={() => setWorkspaces([])}
          className={`h-8 px-3 rounded-full text-xs font-medium ${workspaces.length === 0 ? "bg-slate-900 text-white clara-rail-pill is-active" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
          All my workspaces
        </button>
        {(all || []).map((w) => (
          <button key={w.id} type="button" onClick={() => toggleWs(w.id)} title={`Your role: ${w.role_label}`}
            className={`h-8 px-3 rounded-full text-xs font-medium ${workspaces.includes(w.id) ? "bg-[#7380b6] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
            {w.name}{w.role && w.role !== "owner" && <span className="opacity-70"> · {w.role_label}</span>}
          </button>
        ))}
        {all === null && <Loader2 className="w-4 h-4 animate-spin text-slate-400 self-center" />}
      </div>
      <p className="mt-2 text-xs text-slate-400">The app never does more than your own role allows in a workspace: viewers can only read, editors can't send or delete.</p>
    </div>
  );
}

const scopeSummary = (t) => {
  const s = (t.scopes || DEFAULT_SCOPES).filter((x) => x !== "read").map((x) => SCOPE_INFO[x]?.label.toLowerCase());
  const n = t.workspaces?.length || 0;
  return `Read${s.length ? `, ${s.join(", ")}` : " only"}${n ? ` · ${n} workspace${n === 1 ? "" : "s"}` : ""}`;
};

const LOGOS = [["Claude", "/brand/claude.svg"], ["ChatGPT", "/brand/chatgpt.svg"]];

export default function AiConnectors({ className = "rounded-[28px] bg-white clara-soft p-6" }) {
  const confirm = useConfirm();
  const [tokens, setTokens] = useState(null);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [name, setName] = useState("Claude");
  const [days, setDays] = useState(90);
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  const [scopes, setScopes] = useState(DEFAULT_SCOPES);
  const [workspaces, setWorkspaces] = useState([]);
  const [editing, setEditing] = useState(null);

  const load = () => api.get("/mcp/tokens").then(({ data }) => setTokens(data.tokens || [])).catch(() => setTokens([]));
  useEffect(() => { load(); }, []);

  const start = () => {
    setStep(1); setName("Claude"); setDays(90); setScopes([]); setWorkspaces([]); setCreated(null); setOpen(true);
  };

  const create = async () => {
    setBusy(true);
    try {
      const { data } = await api.post("/mcp/tokens", { name, days, scopes, workspaces });
      setCreated(data);
      setStep(2);
      load();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Could not create the connector");
    } finally {
      setBusy(false);
    }
  };

  const openRights = (t) => { setEditing(t); setScopes(t.scopes || DEFAULT_SCOPES); setWorkspaces(t.workspaces || []); };
  const saveRights = async () => {
    setBusy(true);
    try {
      await api.put(`/mcp/tokens/${editing.id}`, { scopes, workspaces });
      toast.success("Saved. The app uses the new rights from its next request.");
      setEditing(null);
      load();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Could not save");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (t) => {
    const ok = await confirm({
      title: `Disconnect "${t.name}"?`,
      message: "Any AI app using this link loses access to Clara Campaigns right away.",
      confirmText: "Disconnect",
    });
    if (!ok) return;
    try {
      await api.delete(`/mcp/tokens/${t.id}`);
      load();
    } catch {
      toast.error("Could not remove it");
    }
  };

  return (
    <section className={className} data-testid="ai-connectors">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="text-base font-semibold text-slate-900">AI connector (MCP)</h2>
          <div className="mt-2 mb-2 flex flex-wrap items-center gap-2" data-testid="mcp-supported-apps">
            <span className="text-xs text-slate-400">Works with</span>
            {LOGOS.map(([label, src]) => (
              <span key={label} className="inline-flex items-center gap-1.5 h-8 pl-1 pr-3 rounded-full bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700">
                <span className="w-6 h-6 rounded-full flex items-center justify-center" style={{ backgroundColor: "#fff" }}>
                  <img src={src} alt="" className="w-4 h-4 object-contain" />
                </span>
                {label}
              </span>
            ))}
            <span className="text-xs text-slate-400">and other MCP apps</span>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            Just for your account: connect your own Claude, ChatGPT or any app that speaks MCP to Clara Campaigns. It can look at your
            newsletters and their results, and — if you allow it per connector — write drafts, edit, send or delete. Never more than your own rights.
          </p>
        </div>
        <button type="button" onClick={start} data-testid="mcp-connect-btn"
          className="inline-flex items-center gap-2 h-10 px-4 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium">
          Connect an AI app
        </button>
      </div>

      {tokens === null ? (
        <div className="mt-5 rounded-2xl border border-slate-200 divide-y divide-slate-100" role="status" aria-label="Loading">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3.5">
              <Bone className="w-9 h-9 rounded-xl shrink-0" />
              <div className="flex-1 space-y-2"><Bone className="h-3 w-32 rounded-full" /><Bone className="h-2.5 w-52 rounded-full" /></div>
              <Bone className="w-16 h-8 rounded-full" />
            </div>
          ))}
        </div>
      ) : tokens.length > 0 && (
        <div className="mt-5 divide-y divide-slate-100 rounded-2xl border border-slate-200" data-testid="mcp-connectors">
          {tokens.map((t) => {
            const expired = t.expires_at && parseISO(t.expires_at) < new Date();
            return (
              <div key={t.id} className="flex items-center gap-4 px-4 py-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-slate-900 truncate">{t.name}{t.client && t.client !== t.name ? <span className="text-slate-400"> · {t.client}</span> : null}</div>
                  <div className="text-xs text-slate-500">
                    Link ending in …{t.hint} · added {format(parseISO(t.created_at), "d MMM yyyy")} · {t.last_used_at ? `last used ${formatDistanceToNow(parseISO(t.last_used_at), { addSuffix: true })}` : "not used yet"}
                    {t.expires_at && <span className={expired ? "text-red-600" : ""}> · {expiryLabel(t.expires_at)}</span>}
                  </div>
                  <div className="text-xs text-[#5f6ca3] mt-0.5">{scopeSummary(t)}</div>
                </div>
                <button type="button" onClick={() => openRights(t)} data-testid={`mcp-rights-${t.id}`}
                  className="h-9 px-3 rounded-full text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100">Rights</button>
                <button type="button" onClick={() => remove(t)} aria-label="Disconnect"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-slate-100">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto rounded-[28px] bg-white border-slate-200 p-6">
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
            {["Name and rights", "Copy link", "Add to your app"].map((label, i) => (
              <span key={label} className="flex items-center gap-2">
                {i > 0 && <span>›</span>}
                <span className={step === i + 1 ? "text-[#5f6ca3] font-medium" : ""}>{i + 1} {label}</span>
              </span>
            ))}
          </div>

          {step === 1 && (
            <>
              <DialogTitle className="text-lg text-slate-900">Which app is this for?</DialogTitle>
              <DialogDescription className="text-sm text-slate-500">
                Just a name so you recognise the link later. Every app gets its own link, so you can switch one off without touching the others.
              </DialogDescription>
              <input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} data-testid="mcp-name-input"
                className="mt-4 w-full h-11 rounded-2xl border border-slate-200 px-4 text-sm" />
              <p className="mt-5 text-sm text-slate-700">Works for</p>
              <div className="mt-2"><Segmented items={LIFETIMES} value={days} onChange={setDays} label="How long the connector works" /></div>
              <p className="mt-2 text-xs text-slate-400">After that the app loses access and you make a new link.</p>
              <div className="mt-5"><Rights scopes={scopes} setScopes={setScopes} workspaces={workspaces} setWorkspaces={setWorkspaces} /></div>
              <div className="flex justify-end gap-2 mt-6">
                <button type="button" onClick={() => setOpen(false)} className="h-10 px-4 rounded-full text-sm text-slate-600 hover:bg-slate-100">Cancel</button>
                {!scopes.length && <span className="self-center text-xs text-slate-500 mr-auto" data-testid="mcp-rights-needed">Choose what the app may do first</span>}
                <button type="button" onClick={create} disabled={busy || !name.trim() || !scopes.length} data-testid="mcp-create-btn"
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium disabled:opacity-50">
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />} Create link
                </button>
              </div>
            </>
          )}

          {step === 2 && created && (
            <>
              <DialogTitle className="text-lg text-slate-900">Your connector link</DialogTitle>
              <DialogDescription className="text-sm text-slate-500">
                Copy it now: for your safety it's shown only once. Treat it like a password.
                Claude and ChatGPT need this link; for Claude Code and other apps the next step uses a header instead.
              </DialogDescription>
              <div className="mt-4" data-testid="mcp-link"><CopyField value={created.url} /></div>
              <div className="flex justify-end mt-6">
                <button type="button" onClick={() => setStep(3)} className="h-10 px-5 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium">I copied it</button>
              </div>
            </>
          )}

          {step === 3 && created && (
            <>
              <DialogTitle className="text-lg text-slate-900 mb-1">Add Clara Campaigns to your app</DialogTitle>
              <DialogDescription className="sr-only">Steps per app</DialogDescription>
              <Instructions connector={created} />
              <div className="flex justify-between items-center mt-6">
                <button type="button" onClick={() => setStep(2)} className="text-sm text-slate-500 hover:text-slate-900">Show link again</button>
                <button type="button" onClick={() => setOpen(false)} className="h-10 px-5 rounded-full bg-slate-900 text-white text-sm clara-rail-pill is-active">Done</button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(v) => { if (!v) setEditing(null); }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto rounded-[28px] bg-white border-slate-200 p-6" data-testid="mcp-rights-dialog">
          <DialogTitle className="text-lg text-slate-900">Rights for “{editing?.name}”</DialogTitle>
          <DialogDescription className="text-sm text-slate-500">What Claude, ChatGPT or another app may do in Clara Campaigns with this connector.</DialogDescription>
          <div className="mt-4"><Rights scopes={scopes} setScopes={setScopes} workspaces={workspaces} setWorkspaces={setWorkspaces} /></div>
          <div className="flex justify-end gap-2 mt-6">
            <button type="button" onClick={() => setEditing(null)} className="h-10 px-4 rounded-full text-sm text-slate-600 hover:bg-slate-100">Cancel</button>
            <button type="button" onClick={saveRights} disabled={busy || !scopes.length} data-testid="mcp-rights-save"
              className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium disabled:opacity-50">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
