import { useCallback, useEffect, useState, useMemo, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import AppLayout from "@/components/AppLayout";
import api, { formatApiErrorDetail, API } from "@/lib/api";
import { generateHtml, BLOCK_DEFAULTS, renderBlock, footerHtml, SOCIAL_PLATFORMS, FONTS, STYLE_DEFAULTS, videoThumb, darkVariant, darkPreviewHtml, fxOf } from "@/lib/emailHtml";
import { companyLogoUrl } from "@/pages/Branding";
import { ProgressOverlay } from "@/components/ProgressOverlay";
import { Editor as TinyEditor } from "@tinymce/tinymce-react";
import { toast } from "sonner";
import { safeHtml } from "@/lib/safeHtml";
import * as T from "@/lib/blockTree";
import { useConfirm } from "@/components/ConfirmDialog";
import BlockPreview from "@/components/BlockPreview";
import { useAuth } from "@/context/AuthContext";
import { Trash2, ArrowUp, ArrowDown, Loader2, X, Copy, GripVertical, Undo2, Redo2, Plus, ChevronDown } from "lucide-react";

const MERGE_TAGS = [
  { key: "first_name", label: "First name" },
  { key: "last_name", label: "Last name" },
  { key: "name", label: "Full name" },
  { key: "email", label: "Email" },
];

// What you can add, grouped the way people think about an email.
const PALETTE = [
  { group: "Text", items: [
    { type: "title", label: "Heading", hint: "A title or section header" },
    { type: "text", label: "Text", hint: "Paragraphs, lists and links" },
    { type: "quote", label: "Quote", hint: "A highlighted quote or review" },
  ] },
  { group: "Media", items: [
    { type: "image", label: "Image", hint: "A photo or banner" },
    { type: "imagetext", label: "Image + text", hint: "Side by side, stacks on phones" },
    { type: "video", label: "Video", hint: "YouTube link with thumbnail" },
  ] },
  { group: "Actions", items: [
    { type: "button", label: "Button", hint: "One clear call to action" },
    { type: "social", label: "Social links", hint: "Your social profiles" },
  ] },
  { group: "Layout", items: [
    { type: "columns", label: "Columns", hint: "Your own grid of 1–6 columns" },
    { type: "logo", label: "Logo", hint: "Your brand on top" },
    { type: "divider", label: "Divider", hint: "A thin line" },
    { type: "spacer", label: "Space", hint: "Room between blocks" },
    { type: "html", label: "HTML", hint: "Your own code" },
  ] },
];
const LABEL = Object.fromEntries(PALETTE.flatMap((g) => g.items.map((i) => [i.type, i.label])));

const uid = () => Math.random().toString(36).slice(2, 9);
const plain = (h) => String(h || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
function blockSummary(b) {
  const p = b.props || {};
  switch (b.type) {
    case "title": case "quote": case "button": return plain(p.text);
    case "text": return plain(p.text);
    case "imagetext": return plain(p.title);
    case "logo": return p.src ? (p.link ? `Links to ${p.link}` : "Your logo") : "No logo yet";
    case "image": return p.alt || p.caption || (p.src ? "Image" : "No image yet");
    case "video": return p.url || "No link yet";
    case "spacer": return `${p.height || 24}px`;
    case "columns": return `${T.columnUnits(b).join(" + ")} of 12 · ${(p.cells || []).reduce((n, c) => n + (c || []).length, 0)} blocks`;
    case "social": return (p.items || []).filter((i) => i.enabled).map((i) => i.key).join(", ") || "No networks";
    default: return "";
  }
}

const isTyping = (el) => !!el && (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable);
const DT_NEW = "application/x-cc-new";
const DT_MOVE = "application/x-cc-move";

export default function Builder() {
  const { id } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { can, roleLabel } = useAuth();
  const isNew = !id || id === "new";
  // Viewers only look; editors write but don't send. The server checks this as well.
  const readOnly = isNew ? !can("drafts") : !can("edit");

  const [meta, setMeta] = useState({ name: "New newsletter", subject: "", preheader: "" });
  const [style, setStyle] = useState({ ...STYLE_DEFAULTS });
  const [blocks, setBlocksRaw] = useState([]);
  const [selected, setSelected] = useState(null);
  const [mode, setMode] = useState("visual");
  const [device, setDevice] = useState("desktop");
  // How the email is shown while you edit: light, or as a dark-mode mail app shows it. Your choice, apart from the app's theme.
  const [canvasTheme, setCanvasThemeState] = useState(() => { try { return localStorage.getItem("cc_canvas_theme") || "light"; } catch { return "light"; } });
  const setCanvasTheme = (v) => { setCanvasThemeState(v); try { localStorage.setItem("cc_canvas_theme", v); } catch { /* storage unavailable */ } };
  const darkCanvas = canvasTheme === "dark";
  const [leftTab, setLeftTab] = useState("blocks");
  const [rawHtml, setRawHtml] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [showSend, setShowSend] = useState(false);
  const [saving, setSaving] = useState(false);
  const [campaignId, setCampaignId] = useState(isNew ? null : id);
  const [createProgress, setCreateProgress] = useState(false);
  const [branding, setBranding] = useState(null);
  const [fromName, setFromName] = useState("");
  const [autoStatus, setAutoStatus] = useState(""); // "" | "saving" | "saved"
  const [loaded, setLoaded] = useState(isNew);
  const [drag, setDrag] = useState(null); // { kind: "new"|"move", type|id }
  const [dropAt, setDropAt] = useState(null);
  const [hover, setHover] = useState(null); // { type, rect } of the block tile under the mouse
  const hoverTimer = useRef(null);
  const [errors, setErrors] = useState({}); // { subject, blocks }
  const hydrated = useRef(false);
  const hoverIn = (e, type) => {
    const rect = e.currentTarget.getBoundingClientRect();
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHover({ type, rect }), hover ? 0 : 220);
  };
  const hoverOut = () => { clearTimeout(hoverTimer.current); setHover(null); };

  // ── Undo / redo ────────────────────────────────────────────────────────
  const past = useRef([]);
  const future = useRef([]);
  const lastPush = useRef(0);
  const [, force] = useState(0);
  const setBlocks = useCallback((next, { coalesce = false } = {}) => {
    setBlocksRaw((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      if (value === prev) return prev;
      const now = Date.now();
      if (!(coalesce && now - lastPush.current < 800)) {
        past.current = [...past.current.slice(-79), prev];
      }
      lastPush.current = now;
      future.current = [];
      return value;
    });
    force((n) => n + 1);
  }, []);
  const undo = useCallback(() => {
    if (!past.current.length) return;
    setBlocksRaw((cur) => {
      const prev = past.current[past.current.length - 1];
      past.current = past.current.slice(0, -1);
      future.current = [cur, ...future.current];
      return prev;
    });
    lastPush.current = 0;
    force((n) => n + 1);
  }, []);
  const redo = useCallback(() => {
    if (!future.current.length) return;
    setBlocksRaw((cur) => {
      const [next, ...rest] = future.current;
      future.current = rest;
      past.current = [...past.current, cur];
      return next;
    });
    lastPush.current = 0;
    force((n) => n + 1);
  }, []);

  useEffect(() => {
    api.get("/company/branding").then((r) => setBranding(r.data)).catch(() => {});
    api.get("/company/smtp").then((r) => setFromName(r.data?.from_name || "")).catch(() => {});
  }, []);

  // Pre-apply company branding to block defaults (user can still change it).
  const brandDefaults = (type) => {
    const d = JSON.parse(JSON.stringify(BLOCK_DEFAULTS[type] || {}));
    if (!branding) return d;
    const primary = branding.brand_primary;
    if (type === "logo") {
      const l = companyLogoUrl(branding);
      if (l) d.src = l;
      if (branding.website) d.link = branding.website;
    }
    if (["button", "social", "imagetext"].includes(type) && primary) d.bg = primary;
    if (["quote", "video"].includes(type) && primary) d.accent = primary;
    if (type === "title" && branding.brand_accent) d.color = branding.brand_accent;
    return d;
  };
  const makeBlock = (type, props) => ({ id: uid(), type, props: { ...brandDefaults(type), ...(props || {}) } });

  useEffect(() => {
    if (!isNew) {
      api.get(`/campaigns/${id}`).then((r) => {
        setMeta({ name: (r.data.subject || "").trim().slice(0, 200) || r.data.name, subject: r.data.subject || "", preheader: r.data.preheader || "" });
        setStyle({ ...STYLE_DEFAULTS, ...(r.data.style || {}) });
        setBlocksRaw(r.data.blocks || []);
        setRawHtml(r.data.html || "");
        if ((r.data.html || "") && !(r.data.blocks || []).length) setMode("html");
        setLoaded(true);
        setTimeout(() => { hydrated.current = true; }, 200);
      }).catch(() => { toast.error("Newsletter not found"); setLoaded(true); });
    } else {
      const t = setTimeout(() => { hydrated.current = true; }, 900);
      return () => clearTimeout(t);
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const html = useMemo(
    () => (mode === "html" ? rawHtml : generateHtml(blocks, { style, preheader: meta.preheader })),
    [blocks, mode, rawHtml, style, meta.preheader],
  );
  const payload = () => ({ ...meta, style, blocks, html });

  const persist = async () => {
    if (campaignId) {
      await api.put(`/campaigns/${campaignId}`, payload());
    } else {
      const { data } = await api.post("/campaigns", payload());
      setCampaignId(data.id);
      window.history.replaceState(null, "", `/campaigns/${data.id}`);
    }
  };

  // Debounced autosave on any change.
  useEffect(() => {
    if (!hydrated.current || readOnly) return;
    setAutoStatus("saving");
    const t = setTimeout(() => { persist().then(() => setAutoStatus("saved")).catch(() => setAutoStatus("")); }, 1200);
    return () => clearTimeout(t);
  }, [meta, blocks, rawHtml, mode, style]); // eslint-disable-line react-hooks/exhaustive-deps

  const footerLogo = companyLogoUrl(branding) || (branding?.has_logo && branding?.id ? `${API}/company/${branding.id}/logo` : null);
  const footerPreview = useMemo(() => footerHtml(branding, { logoUrl: footerLogo }), [branding, footerLogo]);

  // ── Block actions (blocks can sit at the top or inside a column) ─────
  const top = (index) => ({ parent: null, cell: 0, index });
  const insertAt = (type, index, pos) => {
    const target = pos || top(index ?? blocks.length);
    if (target.parent != null && type === "columns") { toast.error("Columns can't go inside columns"); return; }
    const b = makeBlock(type);
    setBlocks((arr) => T.insertAt(arr, target, b));
    setSelected(b.id);
  };
  const moveBlock = (bid, pos) => {
    const b = T.findBlock(blocks, bid);
    if (b?.type === "columns" && pos.parent != null) { toast.error("Columns can't go inside columns"); return; }
    setBlocks((arr) => T.moveTo(arr, bid, pos));
  };
  const siblings = (pos) => (pos.parent == null ? blocks : (T.findBlock(blocks, pos.parent)?.props?.cells?.[pos.cell] || []));
  const move = (bid, dir) => {
    const pos = T.locate(blocks, bid);
    if (!pos) return;
    const ni = pos.index + dir;
    if (ni < 0 || ni >= siblings(pos).length) return;
    moveBlock(bid, { ...pos, index: dir > 0 ? ni + 1 : ni });
  };
  const duplicate = (bid) => {
    const pos = T.locate(blocks, bid);
    const b = T.findBlock(blocks, bid);
    if (!pos || !b) return;
    const copy = T.cloneBlock(b, uid);
    setBlocks((arr) => T.insertAt(arr, { ...pos, index: pos.index + 1 }, copy));
    setSelected(copy.id);
  };
  const removeBlock = (bid) => {
    setBlocks((arr) => T.removeById(arr, bid)[0]);
    if (selected === bid) setSelected(null);
    toast("Block removed", { action: { label: "Undo", onClick: undo } });
  };
  const updateProps = (bid, patch) => {
    setBlocks((arr) => T.updateById(arr, bid, (b) => ({ ...b, props: { ...b.props, ...patch } })), { coalesce: true });
  };
  const changeGrid = (bid, fn, opts) => setBlocks((arr) => T.updateById(arr, bid, fn), opts);

  const startWith = (layout) => {
    const sets = {
      blank: [],
      announcement: [["logo"], ["image"], ["title", { text: "Big news from us" }], ["text", { text: "<p>Hi {{first_name|there}},</p><p>Tell your readers what changed and why it matters to them.</p>" }], ["button", { text: "Find out more" }], ["social"]],
      newsletter: [["logo"], ["title", { text: "This month at a glance" }], ["text", { text: "<p>Hi {{first_name|there}}, here's what we've been up to.</p>" }], ["imagetext", { title: "First story" }], ["divider"], ["imagetext", { title: "Second story", imageRight: true }], ["quote"], ["button", { text: "Read all news" }], ["social"]],
      promotion: [["logo"], ["title", { text: "20% off this week", level: "h1", align: "center" }], ["text", { text: "<p style=\"text-align:center\">Only until Sunday. Use the code at checkout.</p>", align: "center" }], ["image"], ["button", { text: "Shop now", full: true }], ["spacer"], ["social"]],
    };
    const list = (sets[layout] || []).filter(([t]) => t !== "logo" || companyLogoUrl(branding));
    setBlocks(list.map(([t, props]) => makeBlock(t, props)));
    setSelected(null);
  };

  // ── Drag & drop ────────────────────────────────────────────────────────
  const onDragStartNew = (e, type) => {
    e.dataTransfer.setData(DT_NEW, type);
    e.dataTransfer.effectAllowed = "copy";
    setDrag({ kind: "new", type });
  };
  const onDragStartMove = (e, bid) => {
    e.stopPropagation();
    e.dataTransfer.setData(DT_MOVE, bid);
    e.dataTransfer.effectAllowed = "move";
    setDrag({ kind: "move", id: bid, type: T.findBlock(blocks, bid)?.type });
  };
  const endDrag = () => { setDrag(null); setDropAt(null); };
  const sameTarget = (x, y) => !!x && !!y && x.parent === y.parent && (x.parent == null || x.cell === y.cell) && x.index === y.index;
  // Hovering a block: drop before or after it, in the list it belongs to.
  const overBlock = (e, pos) => {
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    if (pos.parent != null && drag.type === "columns") { e.dataTransfer.dropEffect = "none"; setDropAt(null); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const next = { ...pos, index: e.clientY < r.top + r.height / 2 ? pos.index : pos.index + 1 };
    if (!sameTarget(next, dropAt)) setDropAt(next);
  };
  const overCell = (e, parent, cell, count) => {
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    if (drag.type === "columns") { e.dataTransfer.dropEffect = "none"; setDropAt(null); return; }
    const next = { parent, cell, index: count };
    if (!sameTarget(next, dropAt)) setDropAt(next);
  };
  const doDrop = (e, fallback) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = dropAt || fallback || top(blocks.length);
    const type = e.dataTransfer.getData(DT_NEW);
    const bid = e.dataTransfer.getData(DT_MOVE);
    if (type) insertAt(type, null, pos);
    else if (bid) moveBlock(bid, pos);
    endDrag();
  };

  // ── Keyboard ───────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e) => {
      if (mode !== "visual" || showPreview || showSend) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z" && !isTyping(document.activeElement)) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === "y" && !isTyping(document.activeElement)) { e.preventDefault(); redo(); return; }
      if (!selected || isTyping(document.activeElement)) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeBlock(selected); }
      else if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); duplicate(selected); }
      else if (e.key === "Escape") setSelected(null);
      else if (e.altKey && e.key === "ArrowUp") { e.preventDefault(); move(selected, -1); }
      else if (e.altKey && e.key === "ArrowDown") { e.preventDefault(); move(selected, 1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const save = async () => {
    setSaving(true);
    try {
      await persist();
      toast.success("Saved");
      return true;
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const saveManual = async () => {
    if (!validate()) return;
    const wasNew = !campaignId;
    const ok = await save();
    if (ok && wasNew) setCreateProgress(true);
  };
  const toHtml = async () => {
    if (!(await confirm({ title: "Switch to HTML?", message: "You'll edit the code of this newsletter directly. You can switch back, but changes made in HTML stay in HTML.", confirmText: "Switch to HTML", danger: false }))) return;
    setRawHtml(generateHtml(blocks, { style, preheader: meta.preheader }));
    setMode("html");
  };
  const toVisual = async () => {
    if (rawHtml && rawHtml !== generateHtml(blocks, { style, preheader: meta.preheader })
      && !(await confirm({ title: "Back to the visual editor?", message: "Changes you made in HTML will be replaced by the blocks.", confirmText: "Use the blocks" }))) return;
    setMode("visual");
  };

  useEffect(() => { if (blocks.length) setErrors((x) => (x.blocks ? { ...x, blocks: false } : x)); }, [blocks.length]);

  // Subject and content are required before a newsletter is saved by hand or sent.
  const validate = () => {
    const errs = {
      subject: !meta.subject.trim(),
      blocks: mode === "html" ? !plain(rawHtml) && !/<img/i.test(rawHtml) : blocks.length === 0,
    };
    setErrors(errs);
    if (errs.subject && errs.blocks) toast.error("Add a subject and at least one block first");
    else if (errs.subject) toast.error("Add a subject first", { description: "It's the first thing people see in their inbox." });
    else if (errs.blocks) toast.error(mode === "html" ? "This newsletter is empty" : "Add at least one block first", { description: mode === "html" ? "Write some content in the HTML first." : "Drag a block into the email, or pick a layout." });
    if (errs.subject) document.querySelector("[data-testid=campaign-subject-input]")?.focus();
    return !errs.subject && !errs.blocks;
  };

  const sel = T.findBlock(blocks, selected);
  const subjectLen = meta.subject.length;

  const seg = (on) => `h-8 px-3.5 text-xs font-medium rounded-full transition-colors ${on ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"}`;
  const iconBtn = "w-9 h-9 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent transition-colors";

  return (
    <AppLayout>
      {/* ── Top bar ── */}
      <div className="bg-white rounded-[22px] clara-soft px-4 py-3 mb-4 flex flex-wrap items-center gap-2" data-testid="builder-toolbar">
        <Link to="/campaigns" className="text-sm text-slate-500 hover:text-slate-900 px-2">Newsletters</Link>
        <span className="text-slate-300">/</span>
        <span data-testid="campaign-name" title="The name follows the subject"
          className={`text-[15px] font-semibold px-2 py-1 truncate max-w-[340px] ${meta.subject.trim() ? "text-slate-900" : "text-slate-400"}`}>
          {meta.subject.trim() || "New newsletter"}
        </span>
        <span data-testid="autosave-status" className="text-xs text-slate-400 min-w-[70px]">
          {autoStatus === "saving" ? "Saving…" : autoStatus === "saved" ? "All changes saved" : ""}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {mode === "visual" && (
            <div className="flex items-center">
              <button type="button" onClick={undo} disabled={!past.current.length} className={iconBtn} title="Undo (Ctrl/⌘ Z)" aria-label="Undo" data-testid="undo-btn"><Undo2 className="w-4 h-4" /></button>
              <button type="button" onClick={redo} disabled={!future.current.length} className={iconBtn} title="Redo (Ctrl/⌘ ⇧ Z)" aria-label="Redo" data-testid="redo-btn"><Redo2 className="w-4 h-4" /></button>
            </div>
          )}
          <div className="flex items-center gap-0.5 bg-slate-100 rounded-full p-1">
            <button type="button" onClick={() => setDevice("desktop")} className={seg(device === "desktop")} data-testid="device-desktop">Desktop</button>
            <button type="button" onClick={() => setDevice("mobile")} className={seg(device === "mobile")} data-testid="device-mobile">Phone</button>
          </div>
          <div className="flex items-center gap-0.5 bg-slate-100 rounded-full p-1">
            <button type="button" data-testid="mode-visual" onClick={() => mode !== "visual" && toVisual()} className={seg(mode === "visual")}>Visual</button>
            <button type="button" data-testid="mode-html" onClick={() => mode !== "html" && toHtml()} className={seg(mode === "html")}>HTML</button>
          </div>
          <button type="button" data-testid="preview-btn" onClick={() => setShowPreview(true)}
            className="h-10 px-4 text-sm border border-slate-200 rounded-full hover:bg-slate-50 transition-colors">Preview</button>
          {!readOnly && <button type="button" data-testid="save-btn" onClick={saveManual} disabled={saving}
            className="h-10 px-4 inline-flex items-center gap-1.5 text-sm border border-slate-200 rounded-full hover:bg-slate-50 transition-colors">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save</button>}
          {can("send") && !readOnly && <button type="button" data-testid="send-btn" onClick={async () => { if (validate() && await save()) setShowSend(true); }}
            className="h-10 px-5 text-sm font-medium bg-[#7380b6] hover:bg-[#5f6ca3] text-white rounded-full transition-colors">
            Send</button>}
        </div>
      </div>

      {(readOnly || !can("send")) && (
        <div className="mb-4 rounded-2xl bg-[#7380b6]/10 text-[13px] text-slate-700 px-4 py-2.5" data-testid="builder-role-note">
          {readOnly
            ? <>You're a <b>{roleLabel}</b> in this workspace: you can look at this newsletter, but changes aren't saved.</>
            : <>You're an <b>{roleLabel}</b> in this workspace: your changes are saved, but a manager or the owner sends the newsletter.</>}
        </div>
      )}

      {/* ── Inbox details ── */}
      <div className="bg-white rounded-[22px] clara-soft p-4 mb-4 grid lg:grid-cols-[1fr_1fr_minmax(260px,0.9fr)] gap-4 items-start" data-testid="email-details">
        <label className="block">
          <span className="flex items-baseline justify-between text-[11px] font-medium text-slate-600 mb-1">
            Subject <span className={subjectLen > 70 ? "text-amber-600" : "text-slate-400"}>{subjectLen}/70</span>
          </span>
          <input data-testid="campaign-subject-input" value={meta.subject} placeholder="What's this email about?" maxLength={300}
            onChange={(e) => { const subject = e.target.value; setMeta({ ...meta, subject, name: subject.trim().slice(0, 200) || "New newsletter" }); if (subject.trim()) setErrors((x) => ({ ...x, subject: false })); }}
            aria-invalid={!!errors.subject} aria-describedby={errors.subject ? "subject-error" : undefined}
            style={errors.subject ? { borderColor: "#f87171", boxShadow: "0 0 0 3px rgba(248,113,113,0.25)" } : undefined}
            className={`w-full h-10 text-sm border rounded-xl px-3.5 outline-none focus:ring-2 ${errors.subject ? "border-red-400 focus:ring-red-300/50" : "border-slate-200 focus:ring-[#7380b6]/40"}`} />
          {errors.subject && <span id="subject-error" className="block text-xs text-red-600 mt-1" data-testid="subject-error">Add a subject. It's the first thing people see in their inbox.</span>}
        </label>
        <label className="block">
          <span className="flex items-baseline justify-between text-[11px] font-medium text-slate-600 mb-1">
            Preview text <span className="text-slate-400">shown after the subject in the inbox</span>
          </span>
          <input data-testid="campaign-preheader-input" value={meta.preheader} placeholder="A short teaser, about 40–90 characters" maxLength={200}
            onChange={(e) => setMeta({ ...meta, preheader: e.target.value })}
            className="w-full h-10 text-sm border border-slate-200 rounded-xl px-3.5 outline-none focus:ring-2 focus:ring-[#7380b6]/40" />
        </label>
        <div className="rounded-2xl bg-slate-50 px-4 py-2.5 min-w-0" data-testid="inbox-preview">
          <div className="flex items-baseline gap-2">
            <span className="text-[13px] font-semibold text-slate-900 truncate">{fromName || branding?.name || "Your company"}</span>
            <span className="ml-auto text-[11px] text-slate-400 shrink-0">now</span>
          </div>
          <div className="text-[13px] text-slate-800 truncate">{meta.subject || <span className="text-slate-400">No subject yet</span>}</div>
          <div className="text-[12px] text-slate-500 truncate">{meta.preheader || plain(blocks.find((b) => b.type === "text")?.props?.text) || "Preview text"}</div>
        </div>
      </div>

      {mode === "html" ? (
        <div className="grid lg:grid-cols-2 gap-4">
          <textarea data-testid="html-editor" value={rawHtml} onChange={(e) => setRawHtml(e.target.value)} spellCheck={false}
            className="font-mono text-xs bg-[#0B0D12] text-slate-100 rounded-[22px] p-5 min-h-[640px] outline-none resize-none" />
          <div className="bg-white rounded-[22px] clara-soft overflow-hidden flex justify-center p-3">
            <iframe title="preview" srcDoc={rawHtml} sandbox="" className="h-[640px] border-0 bg-[#ffffff] rounded-xl transition-all" style={{ width: device === "mobile" ? 390 : "100%" }} />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-12 gap-4 items-start">
          {/* ── Left: blocks, layers, style ── */}
          <aside className="col-span-12 lg:col-span-3 xl:col-span-3 lg:sticky lg:top-2">
            <div className="bg-white rounded-[22px] clara-soft p-3 lg:max-h-[calc(100vh-190px)] flex flex-col">
              <div className="flex items-center gap-0.5 bg-slate-100 rounded-full p-1 mb-3" role="tablist">
                {[["blocks", "Add"], ["layers", `Layers${blocks.length ? ` · ${T.countBlocks(blocks)}` : ""}`], ["style", "Style"]].map(([k, l]) => (
                  <button key={k} type="button" role="tab" aria-selected={leftTab === k} onClick={() => setLeftTab(k)} data-testid={`left-tab-${k}`}
                    className={`flex-1 ${seg(leftTab === k)}`}>{l}</button>
                ))}
              </div>
              <div className="overflow-y-auto -mx-1 px-1 pb-1">
                {leftTab === "blocks" && (
                  <div className="space-y-4">
                    <p className="text-[11px] text-slate-500 px-1">Drag a block into the email, or click to add it below the selected one.</p>
                    {PALETTE.map((g) => (
                      <div key={g.group}>
                        <div className="text-[11px] font-semibold text-slate-400 px-1 mb-1.5">{g.group.toUpperCase()}</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {g.items.map((it) => (
                            <button key={it.type} type="button" draggable data-testid={`add-block-${it.type}`}
                              onDragStart={(e) => { hoverOut(); onDragStartNew(e, it.type); }} onDragEnd={endDrag}
                              onMouseEnter={(e) => hoverIn(e, it.type)} onMouseLeave={hoverOut}
                              onFocus={(e) => hoverIn(e, it.type)} onBlur={hoverOut}
                              onClick={() => {
                                const pos = selected && T.locate(blocks, selected);
                                if (!pos) return insertAt(it.type, blocks.length);
                                if (pos.parent != null && it.type === "columns") return insertAt(it.type, T.locate(blocks, pos.parent).index + 1);
                                const sb = T.findBlock(blocks, selected);
                                if (sb?.type === "columns" && it.type !== "columns") return insertAt(it.type, null, { parent: sb.id, cell: 0, index: (sb.props.cells?.[0] || []).length });
                                return insertAt(it.type, null, { ...pos, index: pos.index + 1 });
                              }}
                              className="text-left rounded-2xl border border-slate-200 px-3 py-2.5 hover:border-[#7380b6] hover:bg-[#7380b6]/5 cursor-grab active:cursor-grabbing transition-colors">
                              <span className="block text-[13px] font-medium text-slate-900">{it.label}</span>
                              <span className="block text-[10.5px] leading-snug text-slate-500 mt-0.5">{it.hint}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {leftTab === "layers" && (
                  <LayersList blocks={blocks} selected={selected} onSelect={setSelected} drag={drag}
                    onDragStart={onDragStartMove} onDragEnd={endDrag} onDropAt={(e, i) => { const bid = e.dataTransfer.getData(DT_MOVE); const t = e.dataTransfer.getData(DT_NEW); e.preventDefault(); if (bid) moveBlock(bid, top(i)); else if (t) insertAt(t, i); endDrag(); }} />
                )}
                {leftTab === "style" && <StyleEditor style={style} onChange={(patch) => setStyle((s) => ({ ...s, ...patch }))} />}
              </div>
            </div>
          </aside>

          {/* ── Canvas ── */}
          <section className="col-span-12 lg:col-span-6 xl:col-span-6 min-w-0">
            <div className="flex items-center gap-2 mb-2 px-1">
              <span className="text-[11px] font-semibold text-slate-500">CANVAS</span>
              <div className="flex items-center gap-0.5 bg-slate-100 rounded-full p-0.5" role="radiogroup" aria-label="Canvas colours">
                {[["light", "Light"], ["dark", "Dark"]].map(([k, l]) => (
                  <button key={k} type="button" role="radio" aria-checked={canvasTheme === k} onClick={() => setCanvasTheme(k)} data-testid={`canvas-theme-${k}`}
                    className={`h-7 px-3 text-xs font-medium rounded-full transition-colors ${canvasTheme === k ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"}`}>{l}</button>
                ))}
              </div>
              <span className="text-[11px] text-slate-400 truncate">{darkCanvas ? "About how dark-mode mail apps show your email" : "As most mail apps show your email"}</span>
            </div>
            <div className={`${darkCanvas ? "cc-dark theme-dark" : "light-scope"} rounded-[22px] p-5 min-h-[640px] transition-colors ring-1 ring-black/5`}
              style={{ background: darkCanvas ? darkVariant(style.bg) : style.bg }}
              onClick={() => setSelected(null)}
              onDragOver={(e) => { if (drag) { e.preventDefault(); if (!blocks.length && !dropAt) setDropAt(top(0)); } }}
              onDrop={(e) => doDrop(e, top(blocks.length))} data-testid="builder-canvas">
              {!loaded ? (
                <div className="mx-auto max-w-[600px] space-y-3">{[0, 1, 2].map((i) => <div key={i} className="clara-skel h-24 rounded-xl" />)}</div>
              ) : !blocks.length ? (
                <EmptyCanvas dragging={!!drag} onStart={startWith} error={errors.blocks} />
              ) : (
                <div className={`light-scope mx-auto overflow-hidden shadow-sm transition-all duration-300 ${device === "mobile" ? "cc-phone" : ""}`}
                  style={{ maxWidth: device === "mobile" ? 390 : 600, background: darkCanvas ? darkVariant(style.card) : style.card, borderRadius: Number(style.radius) || 0 }}
                  data-testid="canvas-email">
                  {blocks.map((b, idx) => (
                    <div key={b.id}>
                      <DropLine show={drag && sameTarget(dropAt, top(idx))} />
                      <motion.div layout="position" transition={{ type: "spring", stiffness: 500, damping: 40 }}
                        data-testid={`canvas-block-${b.type}`} data-block-id={b.id}
                        draggable onDragStart={(e) => onDragStartMove(e, b.id)} onDragEnd={endDrag}
                        onDragOver={(e) => overBlock(e, top(idx))} onDrop={(e) => doDrop(e)}
                        onClick={(e) => { e.stopPropagation(); setSelected(b.id); }}
                        onClickCapture={(e) => { const a = e.target.closest && e.target.closest("a"); if (a) e.preventDefault(); }}
                        className={`relative group/blk cursor-pointer outline-offset-[-2px] ${selected === b.id ? "outline outline-2 outline-[#7380b6]" : "hover:outline hover:outline-1 hover:outline-[#7380b6]/50"} ${drag?.id === b.id ? "opacity-40" : ""}`}>
                        {b.type === "columns" ? (
                          <ColumnsCanvas block={b} font={style.font} phone={device === "mobile"} selected={selected} drag={drag} dropAt={dropAt}
                            sameTarget={sameTarget} onSelect={setSelected} onOverBlock={overBlock} onOverCell={overCell} onDrop={doDrop}
                            onDragStart={onDragStartMove} onDragEnd={endDrag} onAdd={(t, pos) => insertAt(t, null, pos)}
                            onMove={move} onCopy={duplicate} onDelete={removeBlock} onGrid={(fn, opts) => changeGrid(b.id, fn, opts)} />
                        ) : (
                          <div className="cc-mail pointer-events-none" dangerouslySetInnerHTML={{ __html: safeHtml(`<table style="width:100%;border-collapse:collapse">${renderBlock(b, { font: style.font })}</table>`) }} />
                        )}
                        {b.type === "logo" && b.props.link && selected === b.id && (
                          <div data-testid="logo-redirect-note"
                            className="absolute bottom-1 left-1 max-w-[70%] bg-[#18181b]/85 text-white text-[10px] font-medium px-2 py-1 rounded-full truncate">
                            Links to {b.props.link}
                          </div>
                        )}
                        <span className={`absolute -top-2.5 left-2 z-10 px-2 h-5 rounded-full bg-[#7380b6] text-white text-[10px] font-medium items-center ${selected === b.id ? "inline-flex" : "hidden group-hover/blk:inline-flex"}`}>{LABEL[b.type] || b.type}</span>
                        <BlockToolbar visible={selected === b.id} first={idx === 0} last={idx === blocks.length - 1}
                          onUp={() => move(b.id, -1)} onDown={() => move(b.id, 1)} onCopy={() => duplicate(b.id)} onDelete={() => removeBlock(b.id)} blockId={b.id} />
                        <InsertButton onPick={(t) => insertAt(t, idx + 1)} />
                      </motion.div>
                    </div>
                  ))}
                  <DropLine show={drag && sameTarget(dropAt, top(blocks.length))} />
                </div>
              )}
              {loaded && blocks.length > 0 && (
                <div className="mx-auto mt-4" style={{ maxWidth: device === "mobile" ? 390 : 600 }} data-testid="footer-preview"
                  onClickCapture={(e) => { const a = e.target.closest && e.target.closest("a"); if (a) e.preventDefault(); }}>
                  <div className="cc-mail light-scope opacity-90" dangerouslySetInnerHTML={{ __html: safeHtml(footerPreview) }} />
                  <div className="text-center text-[10px] text-slate-500 mt-1.5">Footer — added to every email you send</div>
                </div>
              )}
            </div>
            {mode === "visual" && blocks.length > 0 && (
              <p className="text-center text-[11px] text-slate-400 mt-3">
                Drag blocks to reorder · Delete removes · Ctrl/⌘ D duplicates · Alt ↑/↓ moves · Ctrl/⌘ Z undoes
              </p>
            )}
          </section>

          {/* ── Right: settings ── */}
          <aside className="col-span-12 lg:col-span-3 xl:col-span-3 lg:sticky lg:top-2">
            <div className="bg-white rounded-[22px] clara-soft p-4 lg:max-h-[calc(100vh-190px)] overflow-y-auto" data-testid="block-settings">
              {!sel ? (
                <div className="py-6 text-center">
                  <div className="text-sm font-medium text-slate-900">Nothing selected</div>
                  <p className="text-xs text-slate-500 mt-1">Click a block in the email to change its text, look and spacing.</p>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 mb-3">
                    <div className="text-sm font-semibold text-slate-900 flex-1">{LABEL[sel.type] || sel.type}</div>
                    <button type="button" onClick={() => duplicate(sel.id)} className={iconBtn} title="Duplicate" aria-label="Duplicate"><Copy className="w-4 h-4" /></button>
                    <button type="button" onClick={() => removeBlock(sel.id)} className={`${iconBtn} hover:text-red-600`} title="Delete" aria-label="Delete"><Trash2 className="w-4 h-4" /></button>
                  </div>
                  <PropsEditor key={sel.id} block={sel} update={(k, v) => updateProps(sel.id, { [k]: v })} onGrid={(fn, opts) => changeGrid(sel.id, fn, opts)} />
                  {sel.type !== "spacer" && <SpacingEditor block={sel} update={(patch) => updateProps(sel.id, patch)} />}
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      <BlockPreview type={!drag && hover?.type} anchor={!drag && hover?.rect} />
      {showPreview && <PreviewModal html={html} footer={footerPreview} dark={darkCanvas} onClose={() => setShowPreview(false)} />}
      {showSend && campaignId && <SendModal campaignId={campaignId} html={html} onClose={() => setShowSend(false)} onSent={() => navigate(`/campaigns/${campaignId}/analytics`)} />}
      <ProgressOverlay
        open={createProgress}
        title="Newsletter created"
        subtitle="Saving your work…"
        steps={["Saving your newsletter…", "Rendering the email layout…", "Ready to send!"]}
        stepMs={700}
        onComplete={() => setCreateProgress(false)}
      />
    </AppLayout>
  );
}

function DropLine({ show }) {
  return (
    <div className={`relative transition-all ${show ? "h-2" : "h-0"}`}>
      {show && <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-[3px] rounded-full bg-[#7380b6] shadow-[0_0_0_3px_rgba(115,128,182,0.2)]" data-testid="drop-line" />}
    </div>
  );
}

function BlockToolbar({ visible, first, last, onUp, onDown, onCopy, onDelete, blockId, nested }) {
  const b = "w-7 h-7 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-30";
  const hover = nested ? "hidden group-hover/kid:flex" : "hidden group-hover/blk:flex";
  return (
    <div className={`absolute top-1.5 right-1.5 items-center gap-0.5 bg-white rounded-full shadow-[0_4px_14px_rgba(15,23,42,0.14)] border border-slate-200 p-0.5 z-20 ${visible ? "flex" : hover}`}
      onClick={(e) => e.stopPropagation()}>
      <span className="w-7 h-7 flex items-center justify-center text-slate-400 cursor-grab" title="Drag to move"><GripVertical className="w-3.5 h-3.5" /></span>
      <button type="button" className={b} disabled={first} onClick={onUp} title="Move up" aria-label="Move up"><ArrowUp className="w-3.5 h-3.5" /></button>
      <button type="button" className={b} disabled={last} onClick={onDown} title="Move down" aria-label="Move down"><ArrowDown className="w-3.5 h-3.5" /></button>
      <button type="button" className={b} onClick={onCopy} title="Duplicate" aria-label="Duplicate"><Copy className="w-3.5 h-3.5" /></button>
      <button type="button" className={`${b} hover:text-red-600`} onClick={onDelete} title="Delete" aria-label="Delete" data-testid={`delete-block-${blockId}`}><Trash2 className="w-3.5 h-3.5" /></button>
    </div>
  );
}

function InsertButton({ onPick }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="absolute left-1/2 -bottom-3 -translate-x-1/2 z-20 hidden group-hover/blk:block" onClick={(e) => e.stopPropagation()}
      onMouseLeave={() => setOpen(false)}>
      <button type="button" onClick={() => setOpen((o) => !o)} title="Add a block here" aria-label="Add a block here"
        className="w-6 h-6 rounded-full bg-[#7380b6] text-white flex items-center justify-center shadow hover:scale-110 transition-transform">
        <Plus className="w-3.5 h-3.5" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
            className="absolute left-1/2 -translate-x-1/2 top-7 w-56 bg-white rounded-2xl shadow-[0_18px_50px_rgba(15,23,42,0.18)] border border-slate-200 p-1.5 grid grid-cols-2 gap-0.5">
            {PALETTE.flatMap((g) => g.items).map((it) => (
              <button key={it.type} type="button" onClick={() => { onPick(it.type); setOpen(false); }}
                className="text-left text-xs px-2.5 py-1.5 rounded-lg text-slate-700 hover:bg-slate-100">{it.label}</button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const VALIGN = { top: "start", middle: "center", bottom: "end" };

/** The grid in the editor: each column is a drop zone with its own blocks. */
function ColumnsCanvas({ block, font, phone, selected, drag, dropAt, sameTarget, onSelect, onOverBlock, onOverCell, onDrop, onDragStart, onDragEnd, onAdd, onMove, onCopy, onDelete, onGrid }) {
  const p = block.props || {};
  const widths = T.columnUnits(block);
  const gridRef = useRef(null);
  const [resizing, setResizing] = useState(null); // index of the divider being dragged
  // Drag a divider: snap to the 12-part grid.
  const startResize = (e, i) => {
    e.preventDefault();
    e.stopPropagation();
    const el = gridRef.current;
    if (!el) return;
    setResizing(i);
    onSelect(block.id);
    const onMoveP = (ev) => {
      const r = el.getBoundingClientRect();
      const boundary = ((ev.clientX - r.left) / r.width) * T.GRID;
      onGrid((b) => T.setUnits(b, T.moveDivider(T.columnUnits(b), i, boundary)), { coalesce: true });
    };
    const onUp = () => { setResizing(null); window.removeEventListener("pointermove", onMoveP); window.removeEventListener("pointerup", onUp); };
    window.addEventListener("pointermove", onMoveP);
    window.addEventListener("pointerup", onUp);
  };
  const cells = widths.map((_, i) => (p.cells || [])[i] || []);
  const stacked = phone && p.stack !== false;
  const gap = Number.isFinite(Number(p.gap)) ? Number(p.gap) : 16;
  const showGrid = selected === block.id || !!drag || cells.some((c) => !c.length) || cells.some((c) => c.some((k) => k.id === selected));
  return (
    <div style={{ padding: `${p.padTop ?? 8}px 24px ${p.padBottom ?? 8}px`, background: p.blockBg || undefined }} data-testid="columns-canvas">
      <div ref={gridRef} className={`grid relative ${resizing != null ? "select-none" : ""}`} style={{ gridTemplateColumns: stacked ? "minmax(0,1fr)" : widths.map((w) => `minmax(0,${w}fr)`).join(" "), gap: stacked ? 14 : gap, alignItems: VALIGN[p.valign] || "start" }}>
        {resizing != null && (
          <div className="absolute inset-0 pointer-events-none grid z-10" style={{ gridTemplateColumns: "repeat(12, minmax(0,1fr))" }}>
            {Array.from({ length: 12 }, (_, k) => <div key={k} className="border-l border-[#7380b6]/20 first:border-l-0 bg-[#7380b6]/[0.03]" />)}
          </div>
        )}
        {cells.map((cell, ci) => (
          <div key={ci} data-testid={`column-${ci}`}
            onDragOver={(e) => onOverCell(e, block.id, ci, cell.length)} onDrop={(e) => onDrop(e, { parent: block.id, cell: ci, index: cell.length })}
            style={{ alignSelf: VALIGN[p.valign] === "start" ? undefined : VALIGN[p.valign] }}
            className={`group/cell relative min-w-0 min-h-[72px] rounded-lg transition-colors ${showGrid ? "outline outline-1 outline-dashed outline-[#7380b6]/45" : ""} ${drag && dropAt?.parent === block.id && dropAt?.cell === ci ? "bg-[#7380b6]/[0.06]" : ""}`}>
            {cell.map((c, i) => {
              const pos = { parent: block.id, cell: ci, index: i };
              return (
                <div key={c.id}>
                  <DropLine show={drag && sameTarget(dropAt, pos)} />
                  <div data-testid={`canvas-block-${c.type}`} data-block-id={c.id} data-nested="1"
                    draggable onDragStart={(e) => onDragStart(e, c.id)} onDragEnd={onDragEnd}
                    onDragOver={(e) => onOverBlock(e, pos)} onDrop={(e) => onDrop(e)}
                    onClick={(e) => { e.stopPropagation(); onSelect(c.id); }}
                    className={`relative group/kid cursor-pointer outline-offset-[-2px] rounded ${selected === c.id ? "outline outline-2 outline-[#7380b6]" : "hover:outline hover:outline-1 hover:outline-[#7380b6]/60"} ${drag?.id === c.id ? "opacity-40" : ""}`}>
                    <div className="cc-mail pointer-events-none" dangerouslySetInnerHTML={{ __html: safeHtml(`<table style="width:100%;border-collapse:collapse">${renderBlock(c, { font, nested: true })}</table>`) }} />
                    <BlockToolbar nested visible={selected === c.id} first={i === 0} last={i === cell.length - 1}
                      onUp={() => onMove(c.id, -1)} onDown={() => onMove(c.id, 1)} onCopy={() => onCopy(c.id)} onDelete={() => onDelete(c.id)} blockId={c.id} />
                  </div>
                </div>
              );
            })}
            <DropLine show={drag && sameTarget(dropAt, { parent: block.id, cell: ci, index: cell.length })} />
            {(showGrid || resizing != null) && !stacked && (
              <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-1.5 h-4 rounded-full bg-white border border-[#7380b6]/40 text-[9px] font-semibold text-[var(--clara-link)] flex items-center z-10 pointer-events-none tabular-nums">
                {widths[ci]}/12
              </span>
            )}
            {!stacked && ci < cells.length - 1 && !drag && (
              <div role="separator" aria-orientation="vertical" aria-label={`Resize column ${ci + 1}`} aria-valuenow={widths[ci]} aria-valuemin={T.MIN_UNITS} aria-valuemax={12}
                tabIndex={0} data-testid={`column-divider-${ci}`}
                onPointerDown={(e) => startResize(e, ci)} onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }} onClick={(e) => e.stopPropagation()} draggable={false} onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                  e.preventDefault(); e.stopPropagation();
                  const before = widths.slice(0, ci + 1).reduce((a, b) => a + b, 0);
                  onGrid((b) => T.setUnits(b, T.moveDivider(T.columnUnits(b), ci, before + (e.key === "ArrowLeft" ? -1 : 1))));
                }}
                className={`absolute top-0 bottom-0 z-20 w-3 cursor-col-resize group/div flex justify-center ${showGrid || resizing === ci ? "" : "opacity-0 group-hover/blk:opacity-100"}`}
                style={{ right: -(gap / 2) - 6 }}>
                <span className={`w-[3px] h-full rounded-full transition-colors ${resizing === ci ? "bg-[#7380b6]" : "bg-[#7380b6]/30 group-hover/div:bg-[#7380b6]"}`} />
                <span className="absolute top-1/2 -translate-y-1/2 w-3 h-7 rounded-full bg-white border border-[#7380b6] shadow-sm" />
              </div>
            )}
            {!cell.length ? (
              <div className="h-full min-h-[72px] flex flex-col items-center justify-center gap-1.5 text-center px-2 py-3">
                <span className="text-[11px] text-slate-400">{drag ? "Drop here" : `Column ${ci + 1}`}</span>
                {!drag && <AddMenu label="Add block" onPick={(t) => onAdd(t, { parent: block.id, cell: ci, index: 0 })} testid={`column-add-${ci}`} />}
              </div>
            ) : !drag && (
              <div className="hidden group-hover/cell:flex justify-center py-1">
                <AddMenu label="Add" onPick={(t) => onAdd(t, { parent: block.id, cell: ci, index: cell.length })} />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function AddMenu({ label, onPick, testid }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative" onClick={(e) => e.stopPropagation()} onMouseLeave={() => setOpen(false)}>
      <button type="button" onClick={() => setOpen((o) => !o)} data-testid={testid}
        className="h-7 px-3 rounded-full bg-white border border-slate-200 text-[11px] font-medium text-[var(--clara-link)] hover:border-[#7380b6] shadow-sm">+ {label}</button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
            className="absolute left-1/2 -translate-x-1/2 top-8 z-30 w-52 bg-white rounded-2xl shadow-[0_18px_50px_rgba(15,23,42,0.18)] border border-slate-200 p-1.5 grid grid-cols-2 gap-0.5">
            {PALETTE.flatMap((g) => g.items).filter((it) => it.type !== "columns").map((it) => (
              <button key={it.type} type="button" onClick={() => { onPick(it.type); setOpen(false); }}
                className="text-left text-xs px-2.5 py-1.5 rounded-lg text-slate-700 hover:bg-slate-100">{it.label}</button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function EmptyCanvas({ dragging, onStart, error }) {
  const layouts = [
    ["announcement", "Announcement", "Logo, image, heading, text and a button"],
    ["newsletter", "Newsletter", "Several stories with images, a quote and links"],
    ["promotion", "Promotion", "A big offer with one clear button"],
    ["blank", "Start empty", "Drag in the blocks you need"],
  ];
  return (
    <div className={`mx-auto max-w-[600px] rounded-2xl border-2 border-dashed ${dragging ? "border-[#7380b6] bg-[#7380b6]/5" : error ? "border-red-400 bg-red-50/60" : "border-slate-300/70"} p-8 text-center`} data-testid="empty-canvas">
      {error && !dragging && <div className="text-sm font-medium text-red-600 mb-2" data-testid="blocks-error">Your newsletter is still empty. Add at least one block.</div>}
      <div className="text-base font-semibold text-slate-900">{dragging ? "Drop it here" : "Start your newsletter"}</div>
      <p className="text-sm text-slate-500 mt-1">{dragging ? "Let go to add the block." : "Pick a layout to begin, or drag blocks in from the left."}</p>
      {!dragging && (
        <div className="grid sm:grid-cols-2 gap-2 mt-6 text-left">
          {layouts.map(([k, t, d]) => (
            <button key={k} type="button" onClick={(e) => { e.stopPropagation(); onStart(k); }} data-testid={`layout-${k}`}
              className="rounded-2xl bg-white border border-slate-200 px-4 py-3 hover:border-[#7380b6] hover:shadow-sm transition-all">
              <span className="block text-sm font-medium text-slate-900">{t}</span>
              <span className="block text-xs text-slate-500 mt-0.5">{d}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function LayersList({ blocks, selected, onSelect, drag, onDragStart, onDragEnd, onDropAt }) {
  const [over, setOver] = useState(null);
  if (!blocks.length) return <p className="text-xs text-slate-500 px-1 py-4">No blocks yet. Add one from the Add tab.</p>;
  return (
    <div className="space-y-1" data-testid="layers-list" onDragLeave={() => setOver(null)}>
      {blocks.map((b, i) => (
        <div key={b.id}
          onDragOver={(e) => { if (!drag) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setOver(e.clientY < r.top + r.height / 2 ? i : i + 1); }}
          onDrop={(e) => { onDropAt(e, over ?? i); setOver(null); }}>
          {over === i && drag && <div className="h-[3px] rounded-full bg-[#7380b6] mb-1" />}
          <button type="button" draggable onDragStart={(e) => onDragStart(e, b.id)} onDragEnd={() => { setOver(null); onDragEnd(); }}
            onClick={() => onSelect(b.id)} data-testid={`layer-${b.id}`}
            className={`w-full flex items-center gap-2 px-2 py-2 rounded-xl text-left cursor-grab active:cursor-grabbing ${selected === b.id ? "bg-[#7380b6]/10" : "hover:bg-slate-50"}`}>
            <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-slate-900">{LABEL[b.type] || b.type}</span>
              <span className="block text-[11px] text-slate-500 truncate">{blockSummary(b) || "—"}</span>
            </span>
            {b.props?.hideMobile && <span className="text-[10px] text-slate-400 shrink-0">desktop only</span>}
          </button>
          {b.type === "columns" && (b.props.cells || []).map((cell, ci) => (
            <div key={ci} className="ml-6 border-l border-slate-200 pl-2 mt-0.5">
              <div className="text-[10px] font-semibold text-slate-400 px-2 pt-1">COLUMN {ci + 1}</div>
              {!(cell || []).length && <div className="text-[11px] text-slate-400 px-2 pb-1">Empty</div>}
              {(cell || []).map((c) => (
                <button key={c.id} type="button" onClick={() => onSelect(c.id)} data-testid={`layer-${c.id}`}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left ${selected === c.id ? "bg-[#7380b6]/10" : "hover:bg-slate-50"}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] font-medium text-slate-900">{LABEL[c.type] || c.type}</span>
                    <span className="block text-[10.5px] text-slate-500 truncate">{blockSummary(c) || "—"}</span>
                  </span>
                </button>
              ))}
            </div>
          ))}
          {over === blocks.length && i === blocks.length - 1 && drag && <div className="h-[3px] rounded-full bg-[#7380b6] mt-1" />}
        </div>
      ))}
    </div>
  );
}

function Section({ title, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-t border-slate-100 pt-3 mt-3 first:border-0 first:pt-0 first:mt-0">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full flex items-center text-[11px] font-semibold text-slate-500 mb-2">
        <span className="flex-1 text-left">{title.toUpperCase()}</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? "" : "-rotate-90"}`} />
      </button>
      {open && children}
    </div>
  );
}

function ColorField({ label, value, onChange, fallback = "#7380b6", testid }) {
  return (
    <div className="mb-3">
      <L>{label}</L>
      <div className="flex items-center gap-2">
        <input type="color" value={value || fallback} onChange={(e) => onChange(e.target.value)} data-testid={testid}
          className="w-10 h-9 rounded-lg border border-slate-200 p-0.5 bg-white" />
        <input value={value || ""} onChange={(e) => onChange(e.target.value)} placeholder={fallback}
          className="flex-1 min-w-0 text-sm border border-slate-200 rounded-lg px-2.5 h-9 outline-none font-mono" />
      </div>
    </div>
  );
}

function RangeField({ label, value, onChange, min, max, step = 1, unit = "px", placeholder }) {
  const v = value === "" || value == null ? null : Number(value);
  return (
    <div className="mb-3">
      <div className="flex items-baseline justify-between"><L>{label}</L><span className="text-[11px] text-slate-500 tabular-nums">{v == null ? (placeholder || "auto") : `${v}${unit}`}</span></div>
      <input type="range" min={min} max={max} step={step} value={v ?? (Number.isFinite(Number(placeholder)) ? Number(placeholder) : min)} onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#7380b6]" />
    </div>
  );
}

function SpacingEditor({ block, update }) {
  const p = block.props || {};
  return (
    <Section title="Spacing & background" defaultOpen={false}>
      <RangeField label="Space above" value={p.padTop} onChange={(v) => update({ padTop: v })} min={0} max={80} placeholder="default" />
      <RangeField label="Space below" value={p.padBottom} onChange={(v) => update({ padBottom: v })} min={0} max={80} placeholder="default" />
      <ColorField label="Block background" value={p.blockBg} onChange={(v) => update({ blockBg: v })} fallback="#ffffff" />
      <label className="flex items-center gap-2 text-sm text-slate-700 mb-2 cursor-pointer">
        <input type="checkbox" checked={!!p.hideMobile} onChange={(e) => update({ hideMobile: e.target.checked })} className="h-4 w-4 accent-[#7380b6]" />
        Hide on phones
      </label>
      {(p.padTop != null || p.padBottom != null || p.blockBg) && (
        <button type="button" onClick={() => update({ padTop: undefined, padBottom: undefined, blockBg: undefined })} className="text-xs text-[var(--clara-link)] hover:underline">Reset spacing & background</button>
      )}
    </Section>
  );
}

function StyleEditor({ style, onChange }) {
  return (
    <div className="space-y-1" data-testid="style-editor">
      <p className="text-[11px] text-slate-500 px-0.5 mb-3">These apply to the whole email.</p>
      <ColorField label="Page background" value={style.bg} onChange={(v) => onChange({ bg: v })} fallback="#F1F5F9" />
      <ColorField label="Email background" value={style.card} onChange={(v) => onChange({ card: v })} fallback="#ffffff" />
      <div className="mb-3">
        <L>Font</L>
        <select value={style.font} onChange={(e) => onChange({ font: e.target.value })}
          className="w-full h-9 text-sm border border-slate-200 rounded-lg px-2.5 bg-white outline-none">
          {Object.entries(FONTS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
        </select>
      </div>
      <RangeField label="Corner radius" value={style.radius} onChange={(v) => onChange({ radius: v })} min={0} max={32} />
      <button type="button" onClick={() => onChange({ ...STYLE_DEFAULTS })} className="text-xs text-[var(--clara-link)] hover:underline">Reset to default</button>
    </div>
  );
}

function L({ children }) { return <label className="block text-[11px] font-medium text-slate-600 mb-1">{children}</label>; }

// Label with Bold / Italic / Underline switches for one text field of a block.
const FX_BTNS = [["b", "B", "Bold", "font-bold"], ["i", "I", "Italic", "italic font-serif"], ["u", "U", "Underline", "underline"]];
function FxLabel({ block, field, update, children }) {
  const cur = fxOf(block, field);
  const all = (block.props || {}).fx || {};
  const flip = (k) => update("fx", { ...all, [field]: { ...cur, [k]: !cur[k] } });
  return (
    <div className="flex items-end justify-between gap-2 mb-1">
      <label className="block text-[11px] font-medium text-slate-600">{children}</label>
      <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 p-0.5 bg-white" role="group" aria-label="Text style">
        {FX_BTNS.map(([k, t, title, cls]) => (
          <button key={k} type="button" title={title} aria-label={title} aria-pressed={cur[k]}
            data-testid={`fx-${field}-${k}`} onClick={() => flip(k)}
            className={`w-6 h-6 rounded-md text-[12px] leading-none clara-trans ${cls} ${cur[k] ? "bg-[#7380b6] text-white" : "text-slate-500 hover:bg-slate-100"}`}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

function TagInserter({ onInsert }) {
  const [fb, setFb] = useState("");
  const build = (key) => (fb.trim() ? `{{${key}|${fb.trim()}}}` : `{{${key}}}`);
  return (
    <div className="mb-3 -mt-1">
      <div className="text-[11px] font-semibold text-slate-500 mb-1.5 flex items-center gap-1">
        Personalize
      </div>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {MERGE_TAGS.map((t) => (
          <button key={t.key} type="button" data-testid={`insert-tag-${t.key}`}
            onClick={() => onInsert(build(t.key))}
            className="text-[11px] px-2 py-1 rounded-full bg-[#7380b6]/10 text-[var(--clara-link)] hover:bg-[#7380b6]/20 font-medium clara-trans">
            + {t.label}
          </button>
        ))}
      </div>
      <input data-testid="tag-fallback-input" value={fb} onChange={(e) => setFb(e.target.value)}
        placeholder="Fallback when empty (e.g. there)"
        className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 focus:ring-2 focus:ring-[#7380b6] outline-none" />
      <p className="text-[10px] text-slate-400 mt-1 leading-snug">
        Set a fallback so empty names still read nicely (e.g. "Hi there"). Without one, you'll get a notice about contacts missing a name.
      </p>
    </div>
  );
}
function Inp({ testid, value, onChange, placeholder, type = "text" }) {
  return <input data-testid={testid} type={type} value={value ?? ""} placeholder={placeholder}
    onChange={(e) => onChange(e.target.value)}
    className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-1.5 mb-3 outline-none" />;
}
const TINY_SRC = "https://cdn.jsdelivr.net/npm/tinymce@8.9.2/tinymce.min.js";
function RichTextEditor({ blockId, value, onChange }) {
  return (
    <div className="mb-3" data-testid="rich-text-editor">
      <TinyEditor
        key={blockId}
        tinymceScriptSrc={TINY_SRC}
        licenseKey="gpl"
        value={value}
        onEditorChange={(html) => onChange(html)}
        init={{
          base_url: "https://cdn.jsdelivr.net/npm/tinymce@8.9.2",
          suffix: ".min",
          height: 240,
          menubar: false,
          statusbar: false,
          branding: false,
          promotion: false,
          plugins: "lists link autolink",
          toolbar: "bold italic underline | forecolor | alignleft aligncenter alignright | bullist numlist | link | removeformat",
          content_style: "body{font-family:'Segoe UI',Arial,sans-serif;font-size:15px;line-height:1.7;color:#334155;margin:0;outline:none!important}body:focus,body:focus-visible,*:focus,*:focus-visible{outline:none!important}p{margin:0 0 16px}",
        }}
      />
    </div>
  );
}

function ImageUploader({ testid, onUploaded }) {
  const ref = useRef();
  const [busy, setBusy] = useState(false);
  const onFile = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Please choose an image file."); e.target.value = ""; return; }
    if (file.size > 5 * 1024 * 1024) { toast.error("Image too large (max 5 MB)."); e.target.value = ""; return; }
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const { data } = await api.post("/upload/image", fd, { headers: { "Content-Type": "multipart/form-data" } });
      onUploaded(data.url);
      toast.success("Image uploaded");
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
    setBusy(false);
    e.target.value = "";
  };
  return (
    <div className="mb-3">
      <input ref={ref} type="file" accept="image/*" className="hidden" onChange={onFile} data-testid={`${testid}-file`} />
      <button type="button" onClick={() => ref.current?.click()} disabled={busy} data-testid={testid}
        className="w-full inline-flex items-center justify-center gap-2 text-sm border border-slate-200 hover:border-[#7380b6] hover:text-[var(--clara-link)] text-slate-600 rounded-xl px-3.5 py-2.5 transition-colors disabled:opacity-60">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {busy ? "Uploading…" : "Upload image"}
      </button>
    </div>
  );
}
const upsertSocialItem = (items, key, patch) =>
  SOCIAL_PLATFORMS.map((pl) => {
    const found = (items || []).find((i) => i.key === pl.key) || { key: pl.key, enabled: false, url: "" };
    return pl.key === key ? { ...found, ...patch } : found;
  });

function AlignPicker({ value, onChange }) {
  return <Choice value={value || "left"} onChange={onChange} options={[["left", "Left"], ["center", "Center"], ["right", "Right"]]} />;
}

function Toggle({ label, checked, onChange }) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700 mb-3 cursor-pointer">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[#7380b6]" />
      {label}
    </label>
  );
}

function Choice({ value, options, onChange }) {
  return (
    <div className="flex gap-1 mb-3">
      {options.map(([v, l]) => (
        <button key={v} type="button" onClick={() => onChange(v)}
          className={`flex-1 text-xs h-8 rounded-lg border ${value === v ? "bg-[#7380b6]/10 border-[#7380b6] text-[var(--clara-link)] font-medium" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}>{l}</button>
      ))}
    </div>
  );
}

function Area({ value, onChange, rows = 3, placeholder, testid, mono }) {
  return <textarea data-testid={testid} value={value ?? ""} rows={rows} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
    className={`w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 mb-3 outline-none resize-y focus:ring-2 focus:ring-[#7380b6]/40 ${mono ? "font-mono text-xs" : ""}`} />;
}

const PRESET_LIST = [["1-1", "Halves"], ["1-2", "⅓ + ⅔"], ["2-1", "⅔ + ⅓"], ["1-2-1", "¼ + ½ + ¼"], ["1-1-1", "Thirds"], ["1-1-1-1", "Quarters"]];

/** Build your own grid: how many columns, and how wide each one is on a 12-part grid. */
function GridBuilder({ block, onGrid }) {
  const units = T.columnUnits(block);
  const bar = useRef(null);
  const [drag, setDrag] = useState(null);
  const startDrag = (e, i) => {
    e.preventDefault();
    setDrag(i);
    const move = (ev) => {
      const r = bar.current.getBoundingClientRect();
      onGrid((b) => T.setUnits(b, T.moveDivider(T.columnUnits(b), i, ((ev.clientX - r.left) / r.width) * T.GRID)), { coalesce: true });
    };
    const up = () => { setDrag(null); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const setWidth = (i, v) => {
    // Typing a width takes it from (or gives it to) the column next to it.
    const j = i < units.length - 1 ? i + 1 : i - 1;
    if (j < 0) return;
    const want = Math.max(T.MIN_UNITS, Math.min(units[i] + units[j] - T.MIN_UNITS, Math.round(Number(v) || 0)));
    const next = [...units];
    next[j] = units[i] + units[j] - want;
    next[i] = want;
    onGrid((b) => T.setUnits(b, next));
  };
  let at = 0;
  return (
    <div data-testid="grid-builder">
      <div className="flex items-center justify-between mb-2">
        <L>Columns</L>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Fewer columns" disabled={units.length <= 1} onClick={() => onGrid((b) => T.setColumnCount(b, units.length - 1))}
            className="w-7 h-7 rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30" data-testid="grid-fewer">−</button>
          <span className="w-6 text-center text-sm font-semibold text-slate-900 tabular-nums" data-testid="grid-count">{units.length}</span>
          <button type="button" aria-label="More columns" disabled={units.length >= T.MAX_COLUMNS} onClick={() => onGrid((b) => T.setColumnCount(b, units.length + 1))}
            className="w-7 h-7 rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30" data-testid="grid-more">+</button>
        </div>
      </div>

      {/* The grid itself: 12 parts, drag the dividers */}
      <div ref={bar} className={`relative h-14 rounded-xl bg-slate-50 border border-slate-200 mb-1.5 ${drag != null ? "select-none" : ""}`} data-testid="grid-bar">
        <div className="absolute inset-0 grid pointer-events-none" style={{ gridTemplateColumns: "repeat(12,1fr)" }}>
          {Array.from({ length: 12 }, (_, k) => <div key={k} className="border-l border-slate-200 first:border-l-0" />)}
        </div>
        {units.map((u, i) => {
          const left = (at / 12) * 100;
          at += u;
          return (
            <div key={i} className="absolute top-1.5 bottom-1.5 px-[3px]" style={{ left: `${left}%`, width: `${(u / 12) * 100}%` }}>
              <div className="h-full rounded-lg bg-[#7380b6]/80 text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">{u}/12</div>
            </div>
          );
        })}
        {units.slice(0, -1).map((_, i) => {
          const pos = (units.slice(0, i + 1).reduce((a, b) => a + b, 0) / 12) * 100;
          return (
            <div key={i} role="separator" aria-label={`Divider ${i + 1}`} data-testid={`grid-divider-${i}`} onPointerDown={(e) => startDrag(e, i)}
              className="absolute top-0 bottom-0 w-4 -ml-2 cursor-col-resize flex items-center justify-center z-10" style={{ left: `${pos}%` }}>
              <span className={`w-1.5 h-9 rounded-full border-2 border-white shadow ${drag === i ? "bg-[#18181b]" : "bg-[#5f6ca3]"}`} />
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-500 mb-3">Drag the dividers, here or in the email. Widths snap to twelfths.</p>

      {units.length > 1 && (
        <div className="grid gap-1.5 mb-3" style={{ gridTemplateColumns: `repeat(${Math.min(units.length, 3)}, minmax(0,1fr))` }}>
          {units.map((u, i) => (
            <label key={i} className="block">
              <span className="block text-[10px] text-slate-500 mb-0.5">Column {i + 1}</span>
              <select value={u} onChange={(e) => setWidth(i, e.target.value)} data-testid={`grid-width-${i}`}
                className="w-full h-8 text-xs border border-slate-200 rounded-lg px-1.5 bg-white outline-none tabular-nums">
                {Array.from({ length: 11 }, (_, k) => k + 1).filter((n) => n >= T.MIN_UNITS && n <= 12 - T.MIN_UNITS * (units.length - 1)).map((n) => (
                  <option key={n} value={n}>{n}/12 · {Math.round((n / 12) * 100)}%</option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}

      <L>Quick layouts</L>
      <div className="grid grid-cols-3 gap-1.5 mb-1" data-testid="columns-layout">
        {PRESET_LIST.map(([k, label]) => {
          const on = T.COLUMN_PRESETS[k].join() === units.join();
          return (
            <button key={k} type="button" onClick={() => onGrid((b) => T.setLayout(b, k))} title={label} data-testid={`columns-layout-${k}`}
              className={`rounded-lg border p-1.5 ${on ? "border-[#7380b6] bg-[#7380b6]/10" : "border-slate-200 hover:bg-slate-50"}`}>
              <span className="flex gap-0.5 h-4">
                {T.COLUMN_PRESETS[k].map((f, i) => <span key={i} className={`rounded-sm ${on ? "bg-[#7380b6]" : "bg-slate-300"}`} style={{ flex: f }} />)}
              </span>
              <span className="block text-[10px] text-slate-500 mt-1">{label}</span>
            </button>
          );
        })}
      </div>
      {units.length > 1 && (
        <button type="button" onClick={() => onGrid((b) => T.setColumnCount(b, units.length))} className="text-xs text-[var(--clara-link)] hover:underline mt-1">Make all columns equal</button>
      )}
    </div>
  );
}

function PropsEditor({ block, update, onGrid }) {
  const p = block.props;
  switch (block.type) {
    case "columns":
      return (<>
        <Section title="Grid">
          <GridBuilder block={block} onGrid={onGrid} />
        </Section>
        <Section title="Spacing & alignment">
          <p className="text-[11px] text-slate-500 mb-3">Drag blocks into a column, or use + Add in an empty one. Fewer columns? Their blocks move to the last column.</p>
          <RangeField label="Space between columns" value={p.gap ?? 16} onChange={(v) => update("gap", v)} min={0} max={48} />
          <L>Line up</L><Choice value={p.valign || "top"} onChange={(v) => update("valign", v)} options={[["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]]} />
          <Toggle label="Stack under each other on phones" checked={p.stack !== false} onChange={(v) => update("stack", v)} />
        </Section>
      </>);
    case "title":
      return (<>
        <Section title="Content">
          <FxLabel block={block} field="text" update={update}>Text</FxLabel><Inp testid="prop-text" value={p.text} onChange={(v) => update("text", v)} />
          <TagInserter onInsert={(tok) => update("text", (p.text || "") + tok)} />
        </Section>
        <Section title="Look">
          <L>Size</L><Choice value={p.level} onChange={(v) => update("level", v)} options={[["h1", "Large"], ["h2", "Medium"], ["h3", "Small"]]} />
          <L>Alignment</L><AlignPicker value={p.align} onChange={(v) => update("align", v)} />
          <ColorField label="Color" value={p.color} onChange={(v) => update("color", v)} fallback="#0F172A" />
        </Section>
      </>);
    case "text":
      return (<>
        <Section title="Content">
          <RichTextEditor blockId={block.id} value={p.text || ""} onChange={(v) => update("text", v)} />
          <TagInserter onInsert={(tok) => update("text", (p.text || "") + tok)} />
        </Section>
        <Section title="Look">
          <L>Alignment</L><AlignPicker value={p.align} onChange={(v) => update("align", v)} />
          <RangeField label="Text size" value={p.size ?? 15} onChange={(v) => update("size", v)} min={12} max={22} />
          <ColorField label="Color" value={p.color} onChange={(v) => update("color", v)} fallback="#334155" />
        </Section>
      </>);
    case "logo":
      return (<>
        <Section title="Content">
          <ImageUploader testid="upload-logo-btn" onUploaded={(url) => update("src", url)} />
          <L>Image URL</L><Inp testid="prop-src" value={p.src} onChange={(v) => update("src", v)} placeholder="https://…/logo.png" />
          <L>Link (optional)</L><Inp value={p.link} onChange={(v) => update("link", v)} placeholder="https://" />
        </Section>
        <Section title="Look">
          <RangeField label="Width" value={p.width} onChange={(v) => update("width", v)} min={40} max={400} />
          <L>Alignment</L><AlignPicker value={p.align} onChange={(v) => update("align", v)} />
        </Section>
      </>);
    case "image":
      return (<>
        <Section title="Content">
          {p.src && <img src={p.src} alt="" className="w-full max-h-32 object-cover rounded-xl mb-3 border border-slate-100" />}
          <ImageUploader testid="upload-image-btn" onUploaded={(url) => update("src", url)} />
          <L>Image URL</L><Inp testid="prop-src" value={p.src} onChange={(v) => update("src", v)} placeholder="https://…/photo.jpg" />
          <L>Description for screen readers</L><Inp value={p.alt} onChange={(v) => update("alt", v)} placeholder="What's in the picture?" />
          <FxLabel block={block} field="caption" update={update}>Caption (optional)</FxLabel><Inp value={p.caption} onChange={(v) => update("caption", v)} />
          <L>Link (optional)</L><Inp value={p.link} onChange={(v) => update("link", v)} placeholder="https://" />
        </Section>
        <Section title="Look">
          <RangeField label="Width" value={p.width} onChange={(v) => update("width", v)} min={80} max={600} />
          <RangeField label="Rounded corners" value={p.radius ?? 8} onChange={(v) => update("radius", v)} min={0} max={32} />
          <L>Alignment</L><AlignPicker value={p.align || "center"} onChange={(v) => update("align", v)} />
        </Section>
      </>);
    case "imagetext":
      return (<>
        <Section title="Content">
          <ImageUploader testid="upload-imagetext-btn" onUploaded={(url) => update("src", url)} />
          <L>Image URL</L><Inp value={p.src} onChange={(v) => update("src", v)} placeholder="https://…/photo.jpg" />
          <FxLabel block={block} field="title" update={update}>Title</FxLabel><Inp testid="prop-title" value={p.title} onChange={(v) => update("title", v)} />
          <FxLabel block={block} field="text" update={update}>Text</FxLabel><Area value={p.text} onChange={(v) => update("text", v)} rows={4} />
          <FxLabel block={block} field="buttonText" update={update}>Button text (empty = no button)</FxLabel><Inp value={p.buttonText} onChange={(v) => update("buttonText", v)} />
          <L>Link</L><Inp value={p.link} onChange={(v) => update("link", v)} placeholder="https://" />
        </Section>
        <Section title="Look">
          <L>Image</L><Choice value={p.imageRight ? "right" : "left"} onChange={(v) => update("imageRight", v === "right")} options={[["left", "On the left"], ["right", "On the right"]]} />
          <ColorField label="Button color" value={p.bg} onChange={(v) => update("bg", v)} />
          <RangeField label="Rounded corners" value={p.radius ?? 8} onChange={(v) => update("radius", v)} min={0} max={32} />
          <p className="text-[11px] text-slate-500 -mt-1">On phones the image goes above the text.</p>
        </Section>
      </>);
    case "button":
      return (<>
        <Section title="Content">
          <FxLabel block={block} field="text" update={update}>Button text</FxLabel><Inp testid="prop-text" value={p.text} onChange={(v) => update("text", v)} />
          <TagInserter onInsert={(tok) => update("text", (p.text || "") + tok)} />
          <L>Link</L><Inp testid="prop-link" value={p.link} onChange={(v) => update("link", v)} placeholder="https://" />
          {p.link && !/^(https?:|mailto:|tel:)/i.test(p.link) && <p className="text-[11px] text-amber-700 -mt-2 mb-3">Start the link with https://, mailto: or tel:</p>}
        </Section>
        <Section title="Look">
          <ColorField label="Background" value={p.bg} onChange={(v) => update("bg", v)} />
          <ColorField label="Text color" value={p.color} onChange={(v) => update("color", v)} fallback="#ffffff" />
          <RangeField label="Rounded corners" value={p.radius} onChange={(v) => update("radius", v)} min={0} max={30} />
          <Toggle label="Full width" checked={p.full} onChange={(v) => update("full", v)} />
          {!p.full && <><L>Alignment</L><AlignPicker value={p.align} onChange={(v) => update("align", v)} /></>}
        </Section>
      </>);
    case "quote":
      return (<>
        <Section title="Content">
          <FxLabel block={block} field="text" update={update}>Quote</FxLabel><Area testid="prop-text" value={p.text} onChange={(v) => update("text", v)} />
          <FxLabel block={block} field="author" update={update}>Who said it (optional)</FxLabel><Inp value={p.author} onChange={(v) => update("author", v)} />
        </Section>
        <Section title="Look">
          <ColorField label="Line color" value={p.accent} onChange={(v) => update("accent", v)} />
          <ColorField label="Text color" value={p.color} onChange={(v) => update("color", v)} fallback="#0F172A" />
        </Section>
      </>);
    case "video": {
      const thumb = p.thumbnail || videoThumb(p.url);
      return (<>
        <Section title="Content">
          <L>Video link</L><Inp testid="prop-video-url" value={p.url} onChange={(v) => update("url", v)} placeholder="https://www.youtube.com/watch?v=…" />
          <p className="text-[11px] text-slate-500 -mt-2 mb-3">{videoThumb(p.url) ? "We use the YouTube thumbnail automatically." : "Emails can't play video; readers click the picture to watch it."}</p>
          <FxLabel block={block} field="label" update={update}>Button text</FxLabel><Inp value={p.label} onChange={(v) => update("label", v)} />
          <L>Own thumbnail (optional)</L>
          <ImageUploader testid="upload-video-thumb" onUploaded={(url) => update("thumbnail", url)} />
          {thumb && <img src={thumb} alt="" className="w-full rounded-xl mb-3 border border-slate-100" />}
        </Section>
        <Section title="Look">
          <ColorField label="Button color" value={p.accent} onChange={(v) => update("accent", v)} />
          <RangeField label="Rounded corners" value={p.radius ?? 10} onChange={(v) => update("radius", v)} min={0} max={32} />
        </Section>
      </>);
    }
    case "html":
      return (<Section title="Code">
        <Area testid="prop-html" value={p.html} onChange={(v) => update("html", v)} rows={12} mono />
        <p className="text-[11px] text-slate-500 -mt-1">Use inline styles: most email apps ignore style sheets. Scripts are removed.</p>
      </Section>);
    case "divider":
      return (<Section title="Look">
        <ColorField label="Color" value={p.color} onChange={(v) => update("color", v)} fallback="#E2E8F0" />
        <RangeField label="Thickness" value={p.thickness ?? 1} onChange={(v) => update("thickness", v)} min={1} max={6} />
        <Toggle label="Dashed" checked={p.dashed} onChange={(v) => update("dashed", v)} />
      </Section>);
    case "spacer":
      return (<Section title="Look"><RangeField label="Height" value={p.height} onChange={(v) => update("height", v)} min={4} max={120} /></Section>);
    case "social":
      return (<>
        <Section title="Networks">
          <div className="space-y-2 mb-1">
            {SOCIAL_PLATFORMS.map((plat) => {
              const item = (p.items || []).find((i) => i.key === plat.key) || { key: plat.key, enabled: false, url: "" };
              return (
                <div key={plat.key} className="border border-slate-200 rounded-xl p-2.5">
                  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input type="checkbox" data-testid={`social-toggle-${plat.key}`} checked={!!item.enabled}
                      onChange={(e) => update("items", upsertSocialItem(p.items, plat.key, { enabled: e.target.checked }))}
                      className="h-4 w-4 accent-[#7380b6]" />
                    {plat.label}
                  </label>
                  {item.enabled && (
                    <input data-testid={`social-url-${plat.key}`} value={item.url || ""} placeholder="https://…"
                      onChange={(e) => update("items", upsertSocialItem(p.items, plat.key, { url: e.target.value }))}
                      className="mt-2 w-full text-sm border border-slate-200 rounded-lg px-2.5 py-1.5 outline-none focus:ring-2 focus:ring-[#7380b6]/40" />
                  )}
                </div>
              );
            })}
          </div>
        </Section>
        <Section title="Look">
          <ColorField label="Circle color" value={p.bg} onChange={(v) => update("bg", v)} />
          <RangeField label="Size" value={p.size} onChange={(v) => update("size", v)} min={28} max={56} />
          <L>Alignment</L><AlignPicker value={p.align} onChange={(v) => update("align", v)} />
        </Section>
      </>);
    default:
      return null;
  }
}

function PreviewModal({ html, footer, dark: darkStart, onClose }) {
  const [device, setDevice] = useState("desktop");
  const [dark, setDark] = useState(!!darkStart);
  const full = footer
    ? (html.includes("</body>") ? html.replace("</body>", footer + "</body>") : html + footer)
    : html;
  const doc = dark ? darkPreviewHtml(full) : full;
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const seg = (on) => `h-8 px-3.5 text-xs font-medium rounded-full ${on ? "bg-slate-900 text-white" : "text-slate-600"}`;
  return (
    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-[28px] shadow-[0_32px_80px_-20px_rgba(15,23,42,0.35)] w-full max-w-3xl h-[86vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3 border-b border-slate-200 flex items-center gap-3">
          <h3 className="font-semibold flex-1">Preview</h3>
          <div className="flex items-center gap-0.5 bg-slate-100 rounded-full p-1">
            <button type="button" onClick={() => setDevice("desktop")} className={seg(device === "desktop")}>Desktop</button>
            <button type="button" onClick={() => setDevice("mobile")} className={seg(device === "mobile")} data-testid="preview-mobile">Phone</button>
          </div>
          <div className="flex items-center gap-0.5 bg-slate-100 rounded-full p-1">
            <button type="button" onClick={() => setDark(false)} className={seg(!dark)} data-testid="preview-light">Light</button>
            <button type="button" onClick={() => setDark(true)} className={seg(dark)} data-testid="preview-dark">Dark</button>
          </div>
          <button data-testid="close-preview" onClick={onClose} className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-slate-100" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 bg-slate-100 flex justify-center overflow-hidden p-4">
          <iframe title="full-preview" srcDoc={doc} sandbox="" className={`h-full border-0 bg-[#ffffff] transition-all duration-300 ${device === "mobile" ? "rounded-[28px] border-[10px] border-[#18181b]" : "rounded-xl"}`}
            style={{ width: device === "mobile" ? 390 : "100%" }} />
        </div>
      </div>
    </div>
  );
}

// Offset (minutes east of UTC) of `tz` at the given UTC instant — browser-tz independent.
function tzOffsetMinutes(tz, date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(date).reduce((a, p) => { a[p.type] = p.value; return a; }, {});
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return (asUtc - date.getTime()) / 60000;
}
// Convert a wall-clock "YYYY-MM-DDTHH:mm" (intended in tz) to a UTC ISO string.
function wallClockToUtcIso(wall, tz) {
  if (!tz || tz === "UTC") return new Date(wall + ":00Z").toISOString();
  const [d, t] = wall.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  const guessUtc = Date.UTC(y, mo - 1, da, h, mi);
  const off = tzOffsetMinutes(tz, new Date(guessUtc));
  let utc = guessUtc - off * 60000;
  const off2 = tzOffsetMinutes(tz, new Date(utc));
  if (off2 !== off) utc = guessUtc - off2 * 60000;
  return new Date(utc).toISOString();
}
function formatInTz(iso, tz) {
  try {
    return new Date(iso).toLocaleString("en-US", {
      timeZone: tz, dateStyle: "medium", timeStyle: "short",
    }) + ` (${tz})`;
  } catch { return new Date(iso).toLocaleString(); }
}

function SendModal({ campaignId, html = "", onClose, onSent }) {
  const [contacts, setContacts] = useState([]);
  const [selected, setSelected] = useState({});
  const [all, setAll] = useState(true);
  const [sending, setSending] = useState(false);
  const [testing, setTesting] = useState(false);
  const [smtp, setSmtp] = useState(null);
  const [quota, setQuota] = useState(null);
  const [when, setWhen] = useState("now"); // now | schedule
  const [scheduleAt, setScheduleAt] = useState("");
  const [progress, setProgress] = useState(false);
  const [allCats, setAllCats] = useState([]);
  const [cats, setCats] = useState({});

  useEffect(() => {
    api.get("/contacts").then((r) => setContacts(r.data)).catch(() => {});
    api.get("/company/smtp").then((r) => setSmtp(r.data)).catch(() => {});
    api.get("/quota").then((r) => setQuota(r.data)).catch(() => {});
    api.get("/categories").then((r) => setAllCats(r.data)).catch(() => {});
  }, []);

  const tz = smtp?.timezone || "UTC";
  const catIds = Object.keys(cats).filter((k) => cats[k]);

  const sendTest = async () => {
    setTesting(true);
    try {
      const { data } = await api.post(`/campaigns/${campaignId}/test`);
      toast.success(`Test email sent to ${data.sent_to} — check your inbox!`);
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
    setTesting(false);
  };

  const doSend = async () => {
    setSending(true);
    const ids = all ? null : Object.keys(selected).filter((k) => selected[k]);
    const target = catIds.length ? { category_ids: catIds } : { contact_ids: ids };
    try {
      if (when === "schedule") {
        if (!scheduleAt) { toast.error("Please pick a date and time"); setSending(false); return; }
        const iso = wallClockToUtcIso(scheduleAt, tz);
        await api.post(`/campaigns/${campaignId}/schedule`, { ...target, scheduled_at: iso });
        toast.success(`Campaign scheduled for ${formatInTz(iso, tz)}`);
        onSent();
        return;
      }
      const { data } = await api.post(`/campaigns/${campaignId}/send`, target);
      window.dispatchEvent(new Event("clara-sending"));
      setProgress(true);
      const mode = data.mode;
      setTimeout(() => toast.success(`Sending to ${data.recipients} recipient(s)${mode === "simulation" ? " (simulation)" : ""}`, { description: "Follow it live on the next page." }), 100);
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
      setSending(false);
    }
  };

  const count = catIds.length
    ? contacts.filter((c) => c.status !== "unsubscribed" && (c.categories || []).some((id) => catIds.includes(id))).length
    : all ? contacts.filter((c) => c.status !== "unsubscribed").length : Object.values(selected).filter(Boolean).length;

  // Personalization check: which recipients lack a name the newsletter needs.
  const targetContacts = catIds.length
    ? contacts.filter((c) => c.status !== "unsubscribed" && (c.categories || []).some((id) => catIds.includes(id)))
    : all ? contacts.filter((c) => c.status !== "unsubscribed")
      : contacts.filter((c) => selected[c.id]);
  const needFirst = /\{\{\s*(first_name|name)\s*\}\}/i.test(html);
  const needLast = /\{\{\s*(last_name|name)\s*\}\}/i.test(html);
  const usesName = needFirst || needLast;
  const missingName = targetContacts.filter((c) =>
    (needFirst && !(c.first_name || "").trim()) || (needLast && !(c.last_name || "").trim()));

  return (
    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-[28px] shadow-[0_32px_80px_-20px_rgba(15,23,42,0.35)] w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center">
          <h3 className="font-display font-semibold text-lg">Send campaign</h3>
          <button onClick={onClose} className="p-1 hover:bg-slate-100 rounded"><X className="h-5 w-5" /></button>
        </div>
        <div className="p-5 overflow-y-auto">
          {quota && !quota.unlimited && (
            <div className={`mb-4 text-xs rounded-lg p-3 border ${quota.remaining <= 0 ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-slate-50 border-slate-200 text-slate-600"}`}>
              <b className="capitalize">{quota.plan}</b> plan — {quota.used}/{quota.limit} campaigns used in the last {quota.window_days} days.
              {quota.remaining <= 0
                ? " Limit reached — upgrade your license to send more."
                : ` ${quota.remaining} remaining.`}
            </div>
          )}
          {quota && quota.unlimited && (
            <div className="mb-4 text-xs rounded-lg p-3 border bg-emerald-50 border-emerald-200 text-emerald-700">
              <b className="capitalize">{quota.plan}</b> plan — unlimited sending.
            </div>
          )}
          {smtp && !smtp.configured && (
            <div className="mb-4 text-xs bg-amber-50 border border-amber-200 text-amber-700 rounded-lg p-3">
              No SMTP server is set up yet. The campaign will be sent in <b>simulation mode</b> (tracking works, but no real email goes out). Set up SMTP under <b>Email / SMTP</b> to send for real.
            </div>
          )}
          <label className="flex items-center gap-2 mb-3 cursor-pointer">
            <input type="checkbox" data-testid="send-all-checkbox" checked={all} disabled={catIds.length > 0} onChange={(e) => setAll(e.target.checked)} className="h-4 w-4 accent-rose-600" />
            <span className="text-sm text-slate-700">Send to all subscribed contacts</span>
          </label>
          {!all && catIds.length === 0 && (
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {contacts.map((c) => (
                <label key={c.id} className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-slate-50">
                  <input type="checkbox" checked={!!selected[c.id]} onChange={(e) => setSelected({ ...selected, [c.id]: e.target.checked })} className="h-4 w-4 accent-rose-600" />
                  <span className="text-sm text-slate-700">{c.email}</span>
                </label>
              ))}
            </div>
          )}

          <div className="mt-4">
            <div className="text-[12px] font-semibold text-slate-500 mb-2">Or target by tag / category</div>
            {allCats.length > 0 ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {allCats.map((c) => {
                    const on = !!cats[c.id];
                    return (
                      <button key={c.id} type="button" data-testid={`send-cat-${c.id}`}
                        onClick={() => setCats({ ...cats, [c.id]: !on })}
                        className={`inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-full clara-trans ${on ? "bg-rose-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                        <span className="h-2 w-2 rounded-full" style={{ background: on ? "#fff" : c.color }} /> {c.name}
                      </button>
                    );
                  })}
                </div>
                {catIds.length > 0 && <p className="text-xs text-slate-400 mt-2">Sending to everyone in {catIds.length} selected {catIds.length === 1 ? "tag" : "tags"} — {count} subscribed contact(s).</p>}
              </>
            ) : (
              <p data-testid="no-tags-hint" className="text-xs text-slate-400 bg-slate-50 border border-slate-200 rounded-lg p-3">
                No tags yet. Add tags to contacts when you import a CSV (Contacts → Import), then you can send to just that group.
              </p>
            )}
          </div>

          {usesName && missingName.length > 0 && (
            <div data-testid="personalization-warning" className="mt-4 text-xs rounded-lg p-3 border bg-amber-50 border-amber-200 text-amber-800">
              <div className="font-semibold flex items-center gap-1.5">Name can't be personalized for {missingName.length} contact(s)</div>
              <p className="mt-1 leading-relaxed">Your newsletter uses a name field, but these recipients have no name filled in — their greeting will show up blank. Add their name in Contacts to personalize the email.</p>
              <div className="mt-2 max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
                {missingName.map((c) => (
                  <span key={c.id} data-testid={`missing-name-${c.id}`} className="px-2 py-0.5 rounded-full bg-white border border-amber-200 text-amber-700">{c.email}</span>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4">
            <div className="text-[12px] font-semibold text-slate-500 mb-2">When</div>
            <div className="flex items-center gap-1 bg-slate-100 rounded-full p-1 w-fit mb-3">
              <button data-testid="send-when-now" onClick={() => setWhen("now")}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors ${when === "now" ? "bg-slate-900 text-white clara-rail-pill is-active" : "text-slate-600"}`}>Send now</button>
              <button data-testid="send-when-schedule" onClick={() => setWhen("schedule")}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors ${when === "schedule" ? "bg-slate-900 text-white clara-rail-pill is-active" : "text-slate-600"}`}>Schedule</button>
            </div>
            {when === "schedule" && (
              <>
                <input data-testid="schedule-datetime" type="datetime-local" value={scheduleAt}
                  min={new Date(Date.now() + 60000).toISOString().slice(0, 16)}
                  onChange={(e) => setScheduleAt(e.target.value)}
                  className="w-full text-sm border border-slate-200 rounded-xl px-3.5 py-2.5 outline-none" />
                <p className="text-xs text-slate-400 mt-1.5">Time is interpreted in your workspace timezone: <b>{tz}</b>. Change it under Email / SMTP.</p>
              </>
            )}
          </div>
        </div>
        <div className="px-5 py-4 border-t border-slate-200 flex items-center gap-2">
          <button data-testid="send-test-btn" onClick={sendTest} disabled={testing || !campaignId}
            className="px-4 py-2 text-sm border border-[#7380b6] text-[var(--clara-link)] hover:bg-[#7380b6]/5 rounded-full flex items-center gap-2 disabled:opacity-50">
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Send test to myself
          </button>
          <div className="flex-1" />
          <button onClick={onClose} className="px-4 py-2 text-sm border border-slate-200 rounded-full hover:bg-slate-50">Cancel</button>
          <button data-testid="confirm-send-btn" onClick={doSend} disabled={sending || count === 0}
            className="px-4 py-2 text-sm bg-[#7380b6] hover:bg-[#5f6ca3] text-white rounded-full flex items-center gap-2 disabled:opacity-50">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {when === "schedule" ? "Schedule" : `Send to ${count}`}
          </button>
        </div>
      </div>
      <ProgressOverlay
        open={progress}
        title="Sending your campaign"
        subtitle="Delivering to your recipients…"
        steps={["Preparing your newsletter…", "Connecting to your SMTP server…", "Queuing recipients…", "Tracking enabled — all set!"]}
        onComplete={onSent}
      />
    </div>
  );
}
