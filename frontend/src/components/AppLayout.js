import { NavLink, useNavigate, useLocation } from "react-router-dom";
import { useEffect, useState, useRef, useId } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/context/AuthContext";
import api, { formatApiErrorDetail, API } from "@/lib/api";
import GlobalSearch from "@/components/GlobalSearch";
import Onboarding from "@/components/Onboarding";
import { ProgressOverlay } from "@/components/ProgressOverlay";
import { startTour } from "@/lib/useTour";
import { useTheme } from "@/lib/theme";
import { toast } from "sonner";
import {
  LogOut, AlertCircle, ChevronDown, ChevronRight, Plus, Check, X, Crown, Lock, Search, ShieldCheck, ExternalLink,
  LayoutDashboard, Send, BarChart3, Users, Palette, Code2, Mail, Building2, Sun, Moon, SunMoon,
} from "lucide-react";

export const avatarUrl = (u) =>
  (u?.avatar_url || u?.avatar_path) ? `${API}/avatar/${u.id}?v=${u.avatar_version || 0}` : null;

/*
 * Layout from the Clara design: a floating rail on the left, a top bar with
 * the wordmark and round controls, the page title as a big heading, and a
 * dock with the profile button in the bottom-right corner.
 */
const NAV_GROUPS = [
  [
    { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { to: "/campaigns", label: "Campaigns", icon: Send },
    { to: "/analytics", label: "Analytics", icon: BarChart3 },
    { to: "/contacts", label: "Contacts", icon: Users },
  ],
  [
    { to: "/branding", label: "Branding", icon: Palette },
    { to: "/developers", label: "API", icon: Code2 },
    { to: "/integrations", label: "Email / SMTP", icon: Mail },
  ],
];
const ADMIN_GROUP = [{ to: "/admin", label: "Administration", icon: Building2 }];

const SURFACE = "clara-topbtn";

function useIsActive() {
  const location = useLocation();
  return (to) => location.pathname === to || location.pathname.startsWith(to + "/");
}

function useOutside(ref, onOut) {
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) onOut(); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [ref, onOut]);
}

/* ---------- Rail ---------- */

function Rail({ groups, setupOk }) {
  const isActive = useIsActive();
  return (
    <nav aria-label="Clara Campaigns" data-testid="floating-rail"
      className="hidden lg:flex fixed left-6 top-1/2 -translate-y-1/2 z-40 w-16 flex-col items-center gap-0.5 px-2.5 py-3 rounded-[32px] clara-rail clara-rail-in">
      <WorkspaceSwitcher />
      {groups.map((group, gi) => (
        <div key={gi} className="contents">
          {gi > 0 && <span className="my-1.5 h-px w-5 clara-rail-divider" />}
          {group.map((item) => {
            const active = isActive(item.to);
            const Icon = item.icon;
            return (
              <NavLink key={item.to} to={item.to} aria-label={item.label} data-testid={`nav-${item.to.slice(1)}`}
                className={`clara-rail-item relative flex h-[42px] w-[42px] items-center justify-center rounded-full ${active ? "is-active" : ""}`}>
                {active && (
                  <motion.span layoutId="rail-pill" className="absolute inset-0 rounded-full clara-rail-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }} />
                )}
                <Icon className="relative h-[19px] w-[19px]" strokeWidth={1.8} />
                {setupOk[item.to] && (
                  <span data-testid={`nav-check-${item.to.slice(1)}`}
                    className="absolute -right-0.5 -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#7380b6] text-white ring-2 clara-rail-badge">
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                )}
                <span className="clara-tip" aria-hidden="true">{item.label}{setupOk[item.to] ? " · set up" : ""}</span>
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/* Horizontal version of the rail for small screens. */
function MobileNav({ items, setupOk }) {
  const isActive = useIsActive();
  return (
    <nav className="lg:hidden mb-6 flex items-center gap-0.5 p-1.5 rounded-[26px] overflow-x-auto nav-scroll clara-rail">
      {items.map(({ to, label, icon: Icon }) => {
        const active = isActive(to);
        return (
          <NavLink key={to} to={to}
            className={`relative flex shrink-0 items-center gap-1.5 h-9 px-3.5 rounded-[18px] text-sm font-medium whitespace-nowrap ${active ? "clara-rail-pill text-[var(--clara-ink)]" : "text-[var(--clara-soft-text)] hover:text-[var(--clara-text)]"}`}>
            <Icon className="h-4 w-4" strokeWidth={1.8} />
            {label}
            {setupOk[to] && <Check className="h-3.5 w-3.5 text-[#7380B6]" strokeWidth={2.5} />}
          </NavLink>
        );
      })}
    </nav>
  );
}

/* ---------- Workspace switcher (top of the rail) ---------- */

function WorkspaceSwitcher() {
  const { companies, activeCompany, setActiveCompany, loadCompanies } = useAuth();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [switching, setSwitching] = useState(false);
  const ref = useRef();
  useOutside(ref, () => setOpen(false));

  const current = companies.find((c) => c.id === activeCompany);

  const switchTo = (id) => {
    if (id === activeCompany) { setOpen(false); return; }
    setActiveCompany(id);
    setOpen(false);
    setSwitching(true);
  };

  const addCompany = async () => {
    if (!name.trim()) return;
    try {
      const { data } = await api.post("/companies", { name: name.trim() });
      await loadCompanies();
      toast.success("Company added");
      setName(""); setAdding(false);
      switchTo(data.id);
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    }
  };

  const initials = (n = "") => n.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

  return (
    <div className="relative mb-2" ref={ref}>
      <ProgressOverlay open={switching} title="Switching workspace"
        subtitle={`Loading ${current?.name || "your workspace"}…`}
        steps={["Loading campaigns", "Loading contacts", "Refreshing dashboard"]}
        stepMs={500} onComplete={() => window.location.reload()} />
      <button data-testid="workspace-switcher" onClick={() => setOpen(!open)} aria-expanded={open}
        aria-label={`Switch workspace: ${current?.name || "Workspace"}`} title="Switch workspace"
        className="relative flex h-[46px] w-[46px] items-center justify-center rounded-[15px] clara-logo-tile">
        <img src="/clara-mark.png" alt="" className="h-6 w-auto object-contain" />
        <span aria-hidden="true" className="absolute -right-[3px] -bottom-[3px] flex h-4 w-4 items-center justify-center rounded-full border-2 clara-switch-dot">
          <ChevronDown className="h-[9px] w-[9px]" strokeWidth={3} />
        </span>
      </button>
      {open && (
        <div role="menu" aria-label="Switch workspace"
          className="absolute left-[66px] top-0 w-[290px] max-h-[560px] overflow-y-auto p-2.5 rounded-[24px] flex flex-col gap-0.5 clara-pop z-50 clara-pop-surface">
          <span className="px-3 pt-1.5 pb-2 text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--clara-muted)]">Workspaces</span>
          {companies.map((c) => (
            <button key={c.id} role="menuitem" data-testid={`workspace-${c.id}`} onClick={() => switchTo(c.id)}
              className={`clara-menu-item flex items-center gap-3 px-2.5 py-[7px] rounded-2xl text-left ${c.id === activeCompany ? "bg-[var(--clara-raised)]" : ""}`}>
              <span className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[11px] bg-[var(--clara-raised)] text-[var(--clara-soft-text)] text-xs font-bold">
                {initials(c.name)}
              </span>
              <span className="flex-1 min-w-0 flex flex-col leading-tight">
                <span className="text-sm font-semibold truncate">{c.name}</span>
                <span className="text-xs text-[var(--clara-muted)] truncate">{c.campaigns} campaigns · {c.contacts} contacts</span>
              </span>
              {c.id === activeCompany && <Check className="h-4 w-4 text-[var(--clara-link)]" />}
            </button>
          ))}
          <div className="mt-1 pt-1.5 border-t border-[var(--clara-line)]">
            {adding ? (
              <div className="flex items-center gap-2 p-1">
                <input autoFocus data-testid="new-company-input" value={name} onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addCompany()}
                  placeholder="Company name" className="flex-1 min-w-0 h-10 text-sm border border-[var(--clara-line-strong)] rounded-[20px] px-3.5" />
                <button data-testid="confirm-add-company" onClick={addCompany} aria-label="Add"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-[#5F6CA6] text-white"><Check className="h-4 w-4" /></button>
                <button onClick={() => setAdding(false)} aria-label="Cancel"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--clara-muted)] hover:bg-[var(--clara-raised)]"><X className="h-4 w-4" /></button>
              </div>
            ) : (
              <button data-testid="add-company-btn" onClick={() => setAdding(true)}
                className="w-full flex items-center justify-center gap-2 h-11 rounded-2xl border-[1.5px] border-dashed border-[var(--clara-line-strong)] text-[var(--clara-soft-text)] text-sm font-medium hover:text-[var(--clara-text)] hover:border-[#7380B6]">
                <Plus className="h-4 w-4" /> Add company
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Dock (profile, bottom right) ---------- */

function Avatar({ user, size = 48 }) {
  const av = avatarUrl(user);
  const [broken, setBroken] = useState(false);
  const initials = (user?.name || "?").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  if (av && !broken) {
    return <img src={av} alt="" onError={() => setBroken(true)} className="h-full w-full rounded-full object-cover" style={{ maxWidth: size, maxHeight: size }} />;
  }
  return <span className="text-[15px] font-semibold">{initials}</span>;
}

function Dock() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useOutside(ref, () => setOpen(false));
  const plan = user?.license?.plan || "free";

  const Item = ({ icon: Icon, children, onClick, danger, testid, href }) => {
    const cls = `clara-menu-item w-full flex items-center gap-2.5 px-3 py-2.5 rounded-2xl text-left text-sm ${danger ? "is-danger" : ""}`;
    if (href) {
      return (
        <a href={href} target="_blank" rel="noopener noreferrer" data-testid={testid} onClick={() => setOpen(false)} className={cls}>
          <Icon className="h-4 w-4 text-[var(--clara-muted)]" /><span className="flex-1">{children}</span><ExternalLink className="h-3.5 w-3.5 text-[var(--clara-muted)]" />
        </a>
      );
    }
    return (
      <button data-testid={testid} onClick={() => { setOpen(false); onClick(); }} className={cls}>
        <Icon className={`h-4 w-4 ${danger ? "" : "text-[var(--clara-muted)]"}`} />{children}
      </button>
    );
  };

  return (
    <div className="fixed right-6 bottom-6 z-[60] flex flex-col items-center gap-3 clara-dock-in" data-testid="profile-dock" ref={ref}>
      <div className="relative">
        <button data-testid="user-menu-btn" onClick={() => setOpen(!open)} aria-label={`Profile: ${user?.name || ""}`}
          className="relative flex h-14 w-14 items-center justify-center rounded-full border-4 clara-dock-avatar hover:scale-105">
          <Avatar user={user} size={48} />
          <span className="absolute right-[-3px] bottom-[-3px] h-3.5 w-3.5 rounded-full bg-emerald-500 ring-[3px] ring-[var(--clara-surface)]" />
        </button>
        <AnimatePresence>
          {open && (
            <motion.div initial={{ opacity: 0, y: 10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.97 }} transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
              className="absolute right-0 bottom-[68px] w-64 origin-bottom-right p-2 rounded-[24px] clara-pop-surface z-50">
              <div className="flex items-center gap-3 px-2.5 py-2.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full clara-dock-avatar">
                  <Avatar user={user} size={40} />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--clara-text)] truncate">{user?.name}</div>
                  <div className="text-xs text-[var(--clara-muted)] truncate">{user?.email}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 px-2.5 pb-2">
                <span className="px-2.5 py-0.5 rounded-full bg-[#7380B6]/15 text-[var(--clara-link)] text-xs font-semibold capitalize">{plan} plan</span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold"><Lock className="h-3 w-3" /> 2FA</span>
              </div>
              <ThemeSwitch />
              <div className="border-t border-[var(--clara-line)] my-1" />
              <Item icon={ShieldCheck} testid="menu-account" onClick={() => navigate("/settings")}>Account &amp; Security</Item>
              <Item icon={Crown} testid="menu-plans" onClick={() => navigate("/plans")}>Plans &amp; billing</Item>
              <Item icon={ExternalLink} testid="brand-menu-koodh-clara" href="https://clr.koodh.com">Koodh Clara</Item>
              <div className="border-t border-[var(--clara-line)] my-1" />
              <Item icon={LogOut} testid="logout-btn" danger onClick={logout}>Sign out</Item>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/* Light / automatic / dark, the same choice as in Clara. Automatic follows sunrise and sunset. */
function ThemeSwitch() {
  const [, , mode, setMode] = useTheme();
  const opts = [
    { id: "light", label: "Light", icon: Sun },
    { id: "auto", label: "Auto", icon: SunMoon },
    { id: "dark", label: "Dark", icon: Moon },
  ];
  return (
    <div className="px-1.5 pb-1.5" data-testid="theme-switch">
      <div className="clara-seg grid grid-cols-3 gap-0.5 p-0.5 rounded-full" role="radiogroup" aria-label="Theme">
        {opts.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="radio" aria-checked={mode === id} data-testid={`theme-${id}`}
            onClick={() => setMode(id)}
            className={`flex items-center justify-center gap-1.5 h-8 rounded-full text-xs font-medium ${mode === id ? "is-on" : ""}`}>
            <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />{label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- Notices (Clara's announcement pill) ---------- */

function SetupNotice({ testid, title, children, onClick }) {
  return (
    <div data-testid={testid}
      className="flex items-center gap-3 rounded-full bg-white clara-soft pl-2 pr-2 py-2 min-w-0">
      <span className="shrink-0 h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 bg-amber-100 text-amber-800">
        <AlertCircle className="h-3.5 w-3.5" /> Heads up
      </span>
      <p className="min-w-0 flex-1 text-[13px] text-slate-600 truncate" title={typeof children === "string" ? children : undefined}>
        <span className="font-semibold text-slate-900">{title}</span> {children}
      </p>
      <button onClick={onClick}
        className="shrink-0 h-8 px-3.5 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-[12px] font-medium inline-flex items-center gap-1">
        Set up <ChevronRight className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/* ---------- Page header (as in Clara) ---------- */

/** Title and one line of context on the left; view switches, secondary buttons and the main action on the right. */
export function PageHeader({ title, subtitle, actions, children }) {
  return (
    <div className="mb-7 clara-fade-up" data-testid="page-header">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-0 mr-auto">
          <h1 className="text-[30px] leading-[1.1] font-semibold tracking-[-0.02em] text-slate-900">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-5 flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** Segmented control for switching views inside a page (Clara's PageTabs). */
export function PageTabs({ tabs, value, onChange, size = "md" }) {
  const h = size === "sm" ? "h-8 px-3 text-xs" : "h-9 px-4 text-[13px]";
  const group = useId();
  return (
    <div className="flex p-1 rounded-full bg-white clara-soft overflow-x-auto max-w-full" role="tablist">
      {tabs.map((t) => {
        const active = value === t.id;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={active} onClick={() => onChange?.(t.id)} data-testid={t.testId}
            className={`relative shrink-0 rounded-full font-medium inline-flex items-center gap-1.5 transition-colors duration-200 ${h} ${active ? "text-[var(--clara-ink)]" : "text-slate-600 hover:text-slate-900"}`}>
            {active && (
              <motion.span layoutId={`tabs-${group}`} className="absolute inset-0 rounded-full clara-rail-pill"
                transition={{ type: "spring", stiffness: 520, damping: 40 }} />
            )}
            <span className="relative">{t.label}</span>
            {t.count != null && <span className={`relative tabular-nums text-[11px] ${active ? "opacity-70" : "text-slate-400"}`}>{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Header buttons: `primary` is the page's main action (one per page). */
export function HeaderButton({ primary = false, icon: Icon, children, className = "", testid, ...rest }) {
  const look = primary
    ? "bg-[#7380b6] hover:bg-[#5f6ca3] text-white"
    : "bg-white clara-soft text-slate-700 hover:text-slate-900";
  return (
    <button type="button" data-testid={testid}
      className={`h-11 ${children ? "px-4" : "w-11 justify-center"} rounded-full text-sm font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-50 ${look} ${className}`}
      {...rest}>
      {Icon && <Icon className="h-4 w-4" />}
      {children}
    </button>
  );
}

/* ---------- Layout ---------- */

export default function AppLayout({ children, title, subtitle, actions, wide }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [smtp, setSmtp] = useState(null);
  const [apiCfg, setApiCfg] = useState(null);
  const [branding, setBranding] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    document.title = title ? `Clara Campaigns | ${title}` : "Clara Campaigns";
  }, [title]);

  useEffect(() => {
    const h = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  useEffect(() => {
    if (!user) return;
    const onboardingOpen = user.role !== "admin" && user.onboarded !== true;
    if (onboardingOpen) return;
    if (localStorage.getItem("clara_tour_seen")) return;
    const t = setTimeout(() => {
      const started = startTour(location.pathname);
      if (started) localStorage.setItem("clara_tour_seen", "1");
    }, 900);
    return () => clearTimeout(t);
  }, [user, location.pathname]);

  useEffect(() => {
    api.get("/company/smtp").then((r) => setSmtp(r.data)).catch(() => {});
    api.get("/subscribe/settings").then((r) => setApiCfg(r.data)).catch(() => {});
    api.get("/company/branding").then((r) => setBranding(r.data)).catch(() => {});
  }, []);

  // A menu item shows a check when that area is correctly configured.
  const setupOk = {
    "/branding": !!branding?.has_logo,
    "/developers": !!(apiCfg?.connected || apiCfg?.website),
    "/integrations": !!smtp?.configured,
  };

  const groups = user?.role === "admin" ? [...NAV_GROUPS, ADMIN_GROUP] : NAV_GROUPS;
  const flat = groups.flat();
  const pageLabel = flat.find((i) => location.pathname === i.to || location.pathname.startsWith(i.to + "/"))?.label
    || (location.pathname.startsWith("/settings") ? "Account & Security" : location.pathname.startsWith("/plans") ? "Plans & billing" : "");

  const notices = [];
  if (smtp && !smtp.configured && location.pathname !== "/integrations") {
    notices.push(
      <SetupNotice key="smtp" testid="simulation-banner" title="Simulation mode." onClick={() => navigate("/integrations")}>
        No mail server yet, so campaigns are only previewed. Tracking and analytics still work.
      </SetupNotice>
    );
  }
  if (apiCfg && !apiCfg.website && !["/developers", "/plans"].includes(location.pathname)) {
    notices.push(
      <SetupNotice key="api" testid="api-warning-banner" title="Subscribe form not linked." onClick={() => navigate("/developers")}>
        Add your website so people can subscribe from it.
      </SetupNotice>
    );
  }

  return (
    <div className="min-h-screen clara-canvas-bg text-[var(--clara-text)] lg:pl-[104px]">
      {user && user.role !== "admin" && user.onboarded !== true && <Onboarding />}
      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
      <Rail groups={groups} setupOk={setupOk} />

      {/* Top bar, as in Clara: logo lockup, current page, round buttons on the right */}
      <nav className="h-20 sticky top-0 z-30 clara-topbar" data-testid="workspace-topbar">
        <div className="max-w-[1400px] mx-auto px-6 h-full flex items-center gap-3">
          <div className="flex items-center shrink-0 min-w-0">
            <button onClick={() => navigate("/dashboard")} data-testid="brand-logo" aria-label="Clara Campaigns home"
              className="flex items-center gap-3 hover:opacity-80 transition-opacity">
              <img src="/clara-mark.png" alt="" className="h-7 w-auto object-contain" />
              <span className="h-6 w-px bg-slate-200" />
              <span className="font-display font-bold text-slate-900 text-[20px] leading-none whitespace-nowrap tracking-tight">Clara</span>
            </button>
            <span className="font-display font-light text-slate-400 text-[12px] leading-none whitespace-nowrap tracking-tight ml-1.5" data-testid="product-tag">
              Campaigns
            </span>
            {pageLabel && (
              <span className="hidden sm:flex items-center gap-3 ml-3 min-w-0" data-testid="topbar-page-label">
                <span className="h-1 w-1 rounded-full bg-slate-300" />
                <span className="truncate text-[15px] font-medium text-slate-500">{pageLabel}</span>
              </span>
            )}
          </div>
          <div className="flex-shrink-0 ml-auto flex items-center gap-2.5">
            <button data-testid="help-tour-btn" onClick={() => { if (!startTour(location.pathname)) toast.info("No tour for this page yet."); }}
              className="h-12 px-4 rounded-full bg-white clara-soft text-sm font-medium text-slate-700 hover:text-slate-900 transition-all hover:scale-105">
              Help
            </button>
            <button data-testid="global-search-btn" onClick={() => setSearchOpen(true)} title="Search (⌘K)" aria-label="Search"
              className="w-12 h-12 rounded-full bg-white clara-soft flex items-center justify-center transition-all hover:scale-105">
              <Search className="w-[18px] h-[18px] text-slate-500" />
            </button>
          </div>
        </div>
      </nav>

      <div className={`px-4 sm:px-8 pt-2 pb-32 ${wide === false ? "max-w-[1080px] mx-auto" : ""}`}>
        <MobileNav items={flat} setupOk={setupOk} />
        {notices.length > 0 && (
          <div className={`mb-7 grid gap-2.5 ${notices.length > 1 ? "xl:grid-cols-2" : ""}`} data-testid="setup-notices">{notices}</div>
        )}
        <main key={location.pathname} className="clara-page-in min-w-0">
          {(title || subtitle || actions) && <PageHeader title={title} subtitle={subtitle} actions={actions} />}
          {children}
        </main>
      </div>

      <Dock />
    </div>
  );
}

export function PrimaryButton({ children, onClick, testid, icon, ...props }) {
  return <HeaderButton primary testid={testid} onClick={onClick} icon={icon} {...props}>{children}</HeaderButton>;
}
