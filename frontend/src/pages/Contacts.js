import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AppLayout, { PageTabs } from "@/components/AppLayout";
import LoadingSkeleton from "@/components/LoadingSkeleton";
import { useAuth } from "@/context/AuthContext";

import api, { formatApiErrorDetail } from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";
import { toast } from "sonner";
import { Trash2, Search, X, History, Loader2, Pencil } from "lucide-react";
import { BearLoader } from "@/components/BearLoader";
import { withMinDelay } from "@/lib/useLoadingGate";

export default function Contacts() {
  const { can, roleLabel } = useAuth();
  const [searchParams] = useSearchParams();
  const [contacts, setContacts] = useState([]);
  const [q, setQ] = useState(searchParams.get("q") || "");
  const [tagFilter, setTagFilter] = useState([]); // tag labels; a contact matches when it has any of them
  const [tagMenu, setTagMenu] = useState(false);
  const [tagQuery, setTagQuery] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null); // contact being edited
  const [editForm, setEditForm] = useState({ email: "", first_name: "", last_name: "", company: "", tags: "", category_ids: [] });
  const [showImport, setShowImport] = useState(false);
  const [form, setForm] = useState({ email: "", first_name: "", last_name: "", company: "", tags: "" });
  const fileRef = useRef();
  const [historyView, setHistoryView] = useState(null); // { contact, items }
  const [group, setGroup] = useState("all"); // all | subscribed | unsubscribed
  const [catMap, setCatMap] = useState({});
  const [cats, setCats] = useState([]);
  const [importing, setImporting] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importCats, setImportCats] = useState({});
  const [newTag, setNewTag] = useState("");
  const [analysis, setAnalysis] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const confirm = useConfirm();

  const [loaded, setLoaded] = useState(false);
  const load = () => api.get("/contacts").then((r) => setContacts(r.data)).catch(() => {}).finally(() => setLoaded(true));
  useEffect(() => {
    load();
    api.get("/categories").then((r) => {
      setCats(r.data);
      const m = {}; r.data.forEach((c) => { m[c.id] = c.name; }); setCatMap(m);
    }).catch(() => {});
  }, []);

  // Keep the search box in sync with the ?q= URL param (e.g. from global search).
  const urlQ = searchParams.get("q") || "";
  useEffect(() => { setQ(urlQ); }, [urlQ]);

  const SOURCE_LABEL = { imported: "Imported", subscribe_form: "Form", manual: "Manual" };
  const contactTags = (c) => {
    const out = [];
    if (c.status === "pending") out.push({ label: "Awaiting confirmation", kind: "pending" });
    else out.push({ label: c.status === "unsubscribed" ? "Unsubscribed" : "Subscribed", kind: c.status === "unsubscribed" ? "unsub" : "sub" });
    if (c.source && SOURCE_LABEL[c.source]) out.push({ label: SOURCE_LABEL[c.source], kind: "source" });
    (c.categories || []).forEach((id) => catMap[id] && out.push({ label: catMap[id], kind: "cat" }));
    (c.tags || []).forEach((t) => out.push({ label: t, kind: "tag" }));
    return out;
  };
  const TAG_CLS = {
    sub: "bg-emerald-50 text-emerald-600", unsub: "bg-red-50 text-red-600", pending: "bg-amber-50 text-amber-600",
    source: "bg-slate-100 text-slate-500", cat: "bg-indigo-50 text-indigo-600", tag: "bg-amber-50 text-amber-600",
  };

  const add = async () => {
    try {
      await api.post("/contacts", { ...form, tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean) });
      toast.success("Contact added");
      setShowAdd(false);
      setForm({ email: "", first_name: "", last_name: "", company: "", tags: "" });
      load();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };

  const remove = async (id) => {
    await api.delete(`/contacts/${id}`);
    toast.success("Contact removed");
    load();
  };

  const openEdit = (c) => {
    setEditForm({
      email: c.email || "",
      first_name: c.first_name || "",
      last_name: c.last_name || "",
      company: c.company || "",
      tags: (c.tags || []).join(", "),
      category_ids: [...(c.categories || [])],
    });
    setEditing(c);
  };
  const toggleEditCat = (id) => setEditForm((f) => ({
    ...f,
    category_ids: f.category_ids.includes(id) ? f.category_ids.filter((x) => x !== id) : [...f.category_ids, id],
  }));
  const saveEdit = async () => {
    try {
      await api.put(`/contacts/${editing.id}`, {
        email: editForm.email.trim(),
        first_name: editForm.first_name,
        last_name: editForm.last_name,
        company: editForm.company,
        tags: editForm.tags.split(",").map((t) => t.trim()).filter(Boolean),
        category_ids: editForm.category_ids,
      });
      toast.success("Contact updated");
      setEditing(null);
      load();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };

  const pickedCatIds = () => Object.keys(importCats).filter((k) => importCats[k]);
  const resetImport = () => { setImportFile(null); setImportCats({}); setNewTag(""); setAnalysis(null); };
  const refreshCats = () => api.get("/categories").then((r) => {
    setCats(r.data);
    const m = {}; r.data.forEach((c) => { m[c.id] = c.name; }); setCatMap(m);
  }).catch(() => {});
  const onFilePick = (e) => {
    const f = e.target.files[0];
    if (f) { setImportFile(f); setAnalysis(null); }
    e.target.value = "";
  };
  const analyzeImport = async () => {
    if (!importFile) return;
    setAnalyzing(true);
    const fd = new FormData();
    fd.append("file", importFile);
    fd.append("category_ids", pickedCatIds().join(","));
    fd.append("mode", "analyze");
    try {
      const { data } = await api.post("/contacts/import", fd, { headers: { "Content-Type": "multipart/form-data" } });
      if (data.duplicates > 0) setAnalysis(data);
      else await runImport(false);
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
    setAnalyzing(false);
  };
  const runImport = async (overwrite) => {
    if (!importFile) return;
    const start = Date.now();
    setImporting(true);
    try {
      // Create a custom tag on the fly if the user typed one.
      let catIds = pickedCatIds();
      const tagName = newTag.trim();
      if (tagName) {
        const existing = cats.find((c) => (c.name || "").toLowerCase() === tagName.toLowerCase());
        if (existing) {
          if (!catIds.includes(existing.id)) catIds = [...catIds, existing.id];
        } else {
          const { data } = await api.post("/categories", { name: tagName, color: "#7380b6" });
          catIds = [...catIds, data.id];
        }
      }
      const fd = new FormData();
      fd.append("file", importFile);
      fd.append("category_ids", catIds.join(","));
      fd.append("overwrite", overwrite ? "true" : "false");
      fd.append("mode", "import");
      const { data } = await withMinDelay(
        api.post("/contacts/import", fd, { headers: { "Content-Type": "multipart/form-data" } }),
        start, 4000);
      toast.success(`${data.imported} added, ${data.updated} updated, ${data.skipped} skipped`);
      setShowImport(false);
      resetImport();
      load();
      refreshCats();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    } finally {
      setImporting(false);
    }
  };

  const exportCsv = () => {
    if (!contacts.length) return toast.error("No contacts to export");
    const header = ["email", "first_name", "last_name", "company", "tags"];
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [header, ...contacts.map((c) => [c.email, c.first_name, c.last_name, c.company, (c.tags || []).join("|")])];
    const csv = rows.map((r) => r.map(esc).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "contacts.csv"; a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${contacts.length} contacts`);
  };

  const deleteAll = async () => {
    if (!contacts.length) return;
    if (!(await confirm({ title: "Delete all contacts?", message: `This permanently removes all ${contacts.length} contacts. This cannot be undone.`, confirmText: "Delete all" }))) return;
    try {
      const { data } = await api.delete("/contacts");
      toast.success(`Deleted ${data.deleted} contacts`);
      load();
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };

  const openHistory = async (c) => {
    try {
      const { data } = await api.get(`/contacts/${c.id}/history`);
      setHistoryView({ contact: c, items: data });
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };

  const isUnsub = (c) => c.status === "unsubscribed";
  const isPending = (c) => c.status === "pending";
  const subCount = contacts.filter((c) => !isUnsub(c) && !isPending(c)).length;
  const unsubCount = contacts.filter(isUnsub).length;

  // Every tag a contact can carry (categories, own tags, where they came from), with how many have it.
  const tagLabels = (c) => contactTags(c).filter((t) => t.kind !== "sub" && t.kind !== "unsub" && t.kind !== "pending").map((t) => t.label);
  const allTags = (() => {
    const m = new Map();
    contacts.forEach((c) => tagLabels(c).forEach((l) => {
      const kind = contactTags(c).find((t) => t.label === l)?.kind || "tag";
      const cur = m.get(l) || { label: l, kind, count: 0 };
      cur.count += 1;
      m.set(l, cur);
    }));
    const order = { cat: 0, tag: 1, source: 2 };
    return [...m.values()].sort((a, b) => (order[a.kind] - order[b.kind]) || a.label.localeCompare(b.label));
  })();
  const toggleTag = (label) => setTagFilter((f) => (f.includes(label) ? f.filter((x) => x !== label) : [...f, label]));

  const filtered = contacts.filter((c) => {
    if (group === "subscribed" && (isUnsub(c) || isPending(c))) return false;
    if (group === "unsubscribed" && !isUnsub(c)) return false;
    const labels = tagLabels(c);
    if (tagFilter.length && !tagFilter.some((t) => labels.includes(t))) return false;
    // The search box looks in tags too.
    return [c.email, c.first_name, c.last_name, c.company, ...labels].join(" ").toLowerCase().includes(q.toLowerCase());
  });

  const actions = (
    <div className="flex gap-2">
      <button data-testid="export-csv-btn" onClick={exportCsv}
        className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-white clara-soft text-sm font-medium text-slate-700 hover:text-slate-900 transition-colors">
        Export
      </button>
      {can("manage") && <button data-testid="import-csv-btn" onClick={() => setShowImport(true)}
        className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-white clara-soft text-sm font-medium text-slate-700 hover:text-slate-900 transition-colors">
        Import CSV
      </button>}
      {can("owner") && <button data-testid="delete-all-btn" onClick={deleteAll}
        className="inline-flex items-center gap-2 h-11 px-4 rounded-full bg-white clara-soft text-sm font-medium text-red-600 hover:bg-red-50 transition-colors">
        Delete all
      </button>}
      {can("manage") && <button data-testid="add-contact-btn" onClick={() => setShowAdd(true)}
        className="inline-flex items-center gap-2 h-11 px-4 text-sm font-medium bg-[#7380b6] hover:bg-[#5f6ca3] text-white rounded-full transition-colors">
        Contact
      </button>}
    </div>
  );

  if (!can("contacts")) {
    return (
      <AppLayout title="Contacts">
        <section className="rounded-[28px] bg-white clara-soft p-8 max-w-2xl" data-testid="contacts-no-access">
          <h2 className="text-lg font-semibold text-slate-900">Contacts aren't available to you here</h2>
          <p className="text-sm text-slate-500 mt-1">You're a {roleLabel} in this workspace, so names and email addresses stay hidden. Ask the workspace owner if you need them.</p>
        </section>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="Contacts" subtitle={loaded ? `${contacts.length} recipient(s)` : " "} actions={actions}>
      <BearLoader open={importing} label="Importing your contacts…" />
      <div className="mb-5 flex items-center gap-3 flex-wrap">
        <PageTabs value={group} onChange={setGroup}
          tabs={[["all", "All", contacts.length], ["subscribed", "Subscribed", subCount], ["unsubscribed", "Unsubscribed", unsubCount]].map(([id, label, n]) => ({ id, label, count: n, testId: `group-tab-${id}` }))} />
        <div className="relative flex-1 min-w-[180px] max-w-sm">
          <Search className="h-4 w-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
          <input data-testid="contact-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or tag…"
            className="h-11 pl-10 pr-4 rounded-full text-sm w-full bg-white clara-soft border-0 outline-none" />
        </div>
        <div className="relative">
          <button type="button" onClick={() => setTagMenu((o) => !o)} data-testid="tag-filter-btn" aria-expanded={tagMenu}
            className={`h-11 px-4 rounded-full text-sm font-medium clara-soft inline-flex items-center gap-2 ${tagFilter.length ? "bg-[#7380b6] text-white" : "bg-white text-slate-700 hover:text-slate-900"}`}>
            Tags{tagFilter.length ? ` · ${tagFilter.length}` : ""}
          </button>
          {tagMenu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setTagMenu(false)} />
              <div className="absolute left-0 top-12 z-40 w-72 rounded-2xl bg-white clara-soft shadow-[0_18px_50px_rgba(15,23,42,0.18)] p-2" data-testid="tag-filter-menu">
                <input autoFocus value={tagQuery} onChange={(e) => setTagQuery(e.target.value)} placeholder="Find a tag…"
                  className="w-full h-9 px-3 mb-1.5 rounded-xl border border-slate-200 text-sm outline-none" data-testid="tag-filter-search" />
                <div className="max-h-72 overflow-y-auto">
                  {allTags.filter((t) => t.label.toLowerCase().includes(tagQuery.toLowerCase())).map((t) => {
                    const on = tagFilter.includes(t.label);
                    return (
                      <button key={t.label} type="button" onClick={() => toggleTag(t.label)} data-testid={`tag-option-${t.label}`}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-slate-50 ${on ? "bg-[#7380b6]/10" : ""}`}>
                        <span className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${on ? "bg-[#7380b6] border-[#7380b6] text-white" : "border-slate-300"}`}>
                          {on && <svg viewBox="0 0 12 12" className="w-3 h-3"><path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium truncate ${TAG_CLS[t.kind]}`}>{t.label}</span>
                        <span className="ml-auto text-xs text-slate-400 tabular-nums">{t.count}</span>
                      </button>
                    );
                  })}
                  {!allTags.length && <p className="px-2.5 py-3 text-xs text-slate-500">No tags yet.</p>}
                </div>
                {tagFilter.length > 0 && (
                  <button type="button" onClick={() => setTagFilter([])} className="mt-1.5 w-full h-8 rounded-xl text-xs text-slate-600 hover:bg-slate-50">Clear tags</button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {tagFilter.length > 0 && (
        <div className="-mt-2 mb-4 flex flex-wrap items-center gap-1.5" data-testid="tag-filter-chips">
          <span className="text-xs text-slate-500 mr-1">{filtered.length} with</span>
          {tagFilter.map((t, i) => (
            <span key={t} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-xs text-slate-400">or</span>}
              <button type="button" onClick={() => toggleTag(t)} title="Remove"
                className="h-7 pl-3 pr-2 rounded-full bg-[#7380b6]/10 text-[var(--clara-link)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#7380b6]/20">
                {t}<X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="bg-white rounded-[22px] clara-soft overflow-hidden">
        {!loaded ? (
          <LoadingSkeleton rows={6} />
        ) : !filtered.length ? (
          <div className="p-16 text-center text-slate-400">
            <p className="text-sm">No contacts yet. Add one or import a CSV.</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Email</th>
                <th className="text-left px-5 py-3 font-medium">Name</th>
                <th className="text-left px-5 py-3 font-medium hidden md:table-cell">Company</th>
                <th className="text-left px-5 py-3 font-medium hidden md:table-cell">Tags</th>
                <th className="px-5 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => (
                <tr key={c.id} data-testid={`contact-row-${c.id}`} className="hover:bg-slate-50">
                  <td className="px-5 py-3 text-slate-800">
                    <div className="flex items-center gap-2">{c.email}</div>
                  </td>
                  <td className="px-5 py-3 text-slate-600">{`${c.first_name || ""} ${c.last_name || ""}`.trim() || "—"}</td>
                  <td className="px-5 py-3 text-slate-600 hidden md:table-cell">{c.company || "—"}</td>
                  <td className="px-5 py-3 hidden md:table-cell">
                    <div className="flex gap-1 flex-wrap">
                      {contactTags(c).map((t, i) => (
                        ["sub", "unsub", "pending"].includes(t.kind)
                          ? <span key={i} data-testid={`contact-tag-${c.id}`} className={`text-[11px] px-2 py-0.5 rounded-full ${TAG_CLS[t.kind]}`}>{t.label}</span>
                          : <button key={i} type="button" onClick={() => toggleTag(t.label)} data-testid={`contact-tag-${c.id}`} title={`Show everyone with ${t.label}`}
                              className={`text-[11px] px-2 py-0.5 rounded-full hover:ring-1 hover:ring-[#7380b6]/50 ${TAG_CLS[t.kind]} ${tagFilter.includes(t.label) ? "ring-1 ring-[#7380b6]" : ""}`}>{t.label}</button>
                      ))}
                    </div>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {can("manage") && <button data-testid={`edit-contact-${c.id}`} onClick={() => openEdit(c)} title="Edit contact"
                        className="p-1.5 text-slate-400 hover:text-[var(--clara-link)] hover:bg-[#7380b6]/10 rounded-lg transition-colors">
                        <Pencil className="h-4 w-4" />
                      </button>}
                      <button data-testid={`history-contact-${c.id}`} onClick={() => openHistory(c)} title="Campaign history"
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors">
                        <History className="h-4 w-4" />
                      </button>
                      {can("manage") && <button data-testid={`delete-contact-${c.id}`} onClick={() => remove(c.id)} title="Delete"
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors">
                        <Trash2 className="h-4 w-4" />
                      </button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showAdd && (
        <Modal title="Add contact" onClose={() => setShowAdd(false)}>
          <div className="space-y-3">
            <F label="Email *" testid="new-email"><input data-testid="new-email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inp} /></F>
            <div className="grid grid-cols-2 gap-3">
              <F label="First name"><input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} className={inp} /></F>
              <F label="Last name"><input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} className={inp} /></F>
            </div>
            <F label="Company"><input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} className={inp} /></F>
            <F label="Tags (comma-separated)"><input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} className={inp} placeholder="customer, newsletter" /></F>
          </div>
          <div className="flex justify-end gap-2 mt-5">
            <button onClick={() => setShowAdd(false)} className="px-4 py-2 text-sm border border-slate-200 rounded-full hover:bg-slate-50">Cancel</button>
            <button data-testid="save-contact-btn" onClick={add} className="px-4 py-2 text-sm bg-[#7380b6] hover:bg-[#5f6ca3] text-white rounded-full">Save</button>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal title="Edit contact" onClose={() => setEditing(null)}>
          <div className="space-y-3">
            <F label="Email *"><input data-testid="edit-email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className={inp} /></F>
            <div className="grid grid-cols-2 gap-3">
              <F label="First name"><input data-testid="edit-first-name" value={editForm.first_name} onChange={(e) => setEditForm({ ...editForm, first_name: e.target.value })} className={inp} /></F>
              <F label="Last name"><input data-testid="edit-last-name" value={editForm.last_name} onChange={(e) => setEditForm({ ...editForm, last_name: e.target.value })} className={inp} /></F>
            </div>
            <F label="Company"><input data-testid="edit-company" value={editForm.company} onChange={(e) => setEditForm({ ...editForm, company: e.target.value })} className={inp} /></F>
            {cats.length > 0 && (
              <F label="Tags">
                <div className="flex flex-wrap gap-2">
                  {cats.map((c) => {
                    const on = editForm.category_ids.includes(c.id);
                    return (
                      <button key={c.id} type="button" data-testid={`edit-cat-${c.id}`} onClick={() => toggleEditCat(c.id)}
                        className={`inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-full transition-colors ${on ? "bg-[#7380b6] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                        <span className="h-2 w-2 rounded-full" style={{ background: on ? "#fff" : c.color }} /> {c.name}
                      </button>
                    );
                  })}
                </div>
              </F>
            )}
            <F label="Custom tags (comma-separated)"><input data-testid="edit-tags" value={editForm.tags} onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })} className={inp} placeholder="customer, newsletter" /></F>
          </div>
          <div className="flex justify-end gap-2 mt-5">
            <button onClick={() => setEditing(null)} className="px-4 py-2 text-sm border border-slate-200 rounded-full hover:bg-slate-50">Cancel</button>
            <button data-testid="update-contact-btn" onClick={saveEdit} className="px-4 py-2 text-sm bg-[#7380b6] hover:bg-[#5f6ca3] text-white rounded-full">Save changes</button>
          </div>
        </Modal>
      )}

      {showImport && (
        <Modal title="Import CSV" onClose={() => { setShowImport(false); resetImport(); }}>
          {!analysis ? (
            <div className="space-y-4">
              <div data-testid="csv-dropzone" onClick={() => fileRef.current?.click()}
                className="border-2 border-dashed border-slate-300 rounded-xl p-8 text-center cursor-pointer hover:border-rose-400 hover:bg-rose-50/40 transition-colors">
                {importFile
                  ? <p className="text-sm text-slate-800 font-medium" data-testid="csv-filename">{importFile.name}</p>
                  : <p className="text-sm text-slate-600 font-medium">Click to choose a CSV file</p>}
                <p className="text-xs text-slate-400 mt-1">Columns: email, first_name, last_name, company, tags</p>
                <input ref={fileRef} data-testid="csv-file-input" type="file" accept=".csv" className="hidden" onChange={onFilePick} />
              </div>

              <div>
                <div className="text-[12px] font-semibold text-slate-500 mb-2">Assign tags to imported contacts (optional)</div>
                {cats.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-2.5">
                    {cats.map((c) => {
                      const on = !!importCats[c.id];
                      return (
                        <button key={c.id} type="button" data-testid={`import-cat-${c.id}`}
                          onClick={() => setImportCats({ ...importCats, [c.id]: !on })}
                          className={`inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-full transition-colors ${on ? "bg-[#7380b6] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                          <span className="h-2 w-2 rounded-full" style={{ background: on ? "#fff" : c.color }} /> {c.name}
                        </button>
                      );
                    })}
                  </div>
                )}
                <input data-testid="import-new-tag" value={newTag} onChange={(e) => setNewTag(e.target.value)}
                  placeholder="+ Create a new tag (e.g. Customers) — you can send to it later"
                  className="w-full text-sm border border-slate-200 rounded-xl px-3.5 py-2.5 focus:ring-2 focus:ring-[#7380b6] focus:border-[#7380b6] outline-none" />
                <p className="text-[11px] text-slate-400 mt-1">Tags let you send a newsletter to just this group later.</p>
              </div>

              <button data-testid="start-import-btn" onClick={analyzeImport} disabled={!importFile || analyzing}
                className="w-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium px-4 py-2.5 rounded-full flex items-center justify-center gap-2 disabled:opacity-50">
                {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Import
              </button>
            </div>
          ) : (
            <div className="space-y-4" data-testid="import-overwrite-prompt">
              <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl p-4">
                <div className="text-sm text-slate-700">
                  <b>{analysis.duplicates} contact(s)</b> in this file already exist.
                  {analysis.new > 0 && <> {analysis.new} new contact(s) will be added.</>}
                  <p className="mt-1 text-slate-500">
                    Do you want to overwrite the existing contacts with the new data{pickedCatIds().length ? " and apply the selected tags" : ""}?
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <button data-testid="import-overwrite-btn" onClick={() => runImport(true)} disabled={importing}
                  className="w-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium px-4 py-2.5 rounded-full disabled:opacity-50">
                  Overwrite existing ({analysis.duplicates})
                </button>
                <button data-testid="import-skip-btn" onClick={() => runImport(false)} disabled={importing}
                  className="w-full border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium px-4 py-2.5 rounded-full disabled:opacity-50">
                  Skip existing, add {analysis.new} new
                </button>
                <button onClick={() => setAnalysis(null)} className="text-xs text-slate-400 hover:text-slate-600 mt-1">Back</button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {historyView && (
        <Modal title={`Campaign history — ${historyView.contact.email}`} onClose={() => setHistoryView(null)}>
          {!historyView.items.length ? (
            <p className="text-sm text-slate-400 py-6 text-center">This contact hasn't received any campaigns yet.</p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {historyView.items.map((h, i) => (
                <div key={i} data-testid={`history-row-${i}`} className="flex items-center justify-between border border-slate-100 rounded-xl px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate">{h.campaign}</div>
                    <div className="text-xs text-slate-400">{h.sent_at ? new Date(h.sent_at).toLocaleString() : "—"}</div>
                  </div>
                  <div className="flex items-center gap-2 text-xs shrink-0">
                    {h.opened
                      ? <span className="text-emerald-600 font-medium bg-emerald-50 rounded-full px-2 py-0.5">Opened{h.open_count ? ` ${h.open_count}×` : ""}</span>
                      : <span className="text-slate-400 bg-slate-100 rounded-full px-2 py-0.5">Not opened</span>}
                    {h.clicked && <span className="text-amber-600 font-medium bg-amber-50 rounded-full px-2 py-0.5">Clicked</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </AppLayout>
  );
}

const inp = "w-full text-sm border border-slate-200 rounded-xl px-3.5 py-2.5 outline-none";
function F({ label, children }) { return <div><label className="block text-xs font-medium text-slate-600 mb-1">{label}</label>{children}</div>; }
function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-[28px] shadow-[0_32px_80px_-20px_rgba(15,23,42,0.35)] w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-display font-semibold text-lg">{title}</h3>
          <button onClick={onClose} className="p-1 hover:bg-slate-100 rounded"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
