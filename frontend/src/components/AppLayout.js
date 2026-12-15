import { NavLink, useNavigate, useLocation } from "react-router-dom";
import { Fragment, useCallback, useEffect, useState, useId } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/context/AuthContext";
import api, { formatApiErrorDetail, API, BG } from "@/lib/api";
import GlobalSearch from "@/components/GlobalSearch";
import Onboarding from "@/components/Onboarding";
import McpChatHead from "@/components/McpChatHead";
import SupportCenter, { HelpButton } from "@/components/SupportCenter";
import FocusSetup from "@/components/FocusSetup";
import KoodhQueueBar from "@/components/KoodhQueueBar";
import { StatusSection, shownStatus } from "@/components/KoodhStatus";
import { onOpenFocus, openFocus, setPresence, useKoodhPresence } from "@/lib/koodhPresence";
import Tour from "@/components/Tour";
import { useSendingHead } from "@/components/SendingHead";
import { ProgressOverlay } from "@/components/ProgressOverlay";
import { startTour } from "@/lib/useTour";
import { useTheme, nextChange, formatTime } from "@/lib/theme";
import { toast } from "sonner";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { ChevronDown, ChevronRight, Check, X, Lock } from "lucide-react";
import { SquaresFour } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { PaperPlaneTilt } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { ChartBar } from "@phosphor-icons/react/dist/csr/ChartBar";
import { UsersThree } from "@phosphor-icons/react/dist/csr/UsersThree";
import { QrCode } from "@phosphor-icons/react/dist/csr/QrCode";
import { Palette } from "@phosphor-icons/react/dist/csr/Palette";
import { BracketsCurly } from "@phosphor-icons/react/dist/csr/BracketsCurly";
import { EnvelopeSimple } from "@phosphor-icons/react/dist/csr/EnvelopeSimple";
import { Buildings } from "@phosphor-icons/react/dist/csr/Buildings";
import { UserCircleGear } from "@phosphor-icons/react/dist/csr/UserCircleGear";
import { CrownSimple } from "@phosphor-icons/react/dist/csr/CrownSimple";
import { ArrowSquareOut } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { SignOut } from "@phosphor-icons/react/dist/csr/SignOut";
import { Sun } from "@phosphor-icons/react/dist/csr/Sun";
import { Moon } from "@phosphor-icons/react/dist/csr/Moon";
import { CircleHalfTilt } from "@phosphor-icons/react/dist/csr/CircleHalfTilt";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { Plus } from "@phosphor-icons/react/dist/csr/Plus";
import { WarningCircle } from "@phosphor-icons/react/dist/csr/WarningCircle";

export const avatarUrl = (u) =>
  (u?.avatar_url || u?.avatar_path) ? `${API}/avatar/${u.id}?v=${u.avatar_version || 0}` : null;

/*
 * The Clara shell: a floating rail on the left, the top bar, and the profile
 * dock in the bottom-right corner. Markup and classes follow Clara's own
 * FloatingRail, RailSwitcher and ProfileDock so both apps look and move the same.
 */
const NAV_GROUPS = [
  [
    { to: "/dashboard", label: "Dashboard", icon: SquaresFour },
    { to: "/campaigns", label: "Campaigns", icon: PaperPlaneTilt },
    { to: "/analytics", label: "Analytics", icon: ChartBar },
    { to: "/contacts", label: "Contacts", icon: UsersThree },
    { to: "/qr", label: "QR codes", icon: QrCode },
  ],
  [
    { to: "/branding", label: "Branding", icon: Palette },
    { to: "/developers", label: "API", icon: BracketsCurly },
    { to: "/integrations", label: "Email / SMTP", icon: EnvelopeSimple },
  ],
];
const ADMIN_GROUP = [{ to: "/admin", label: "Administration", icon: Buildings }];
const THEME_LABELS = { auto: "Auto", light: "Light", dark: "Dark" };
const MENU_ITEM = "cursor-pointer rounded-xl text-slate-600 focus:text-slate-900 focus:bg-slate-100";

function useIsActive() {
  const location = useLocation();
  return (to) => location.pathname === to || location.pathname.startsWith(to + "/");
}

/* ---------- Rail (Clara's FloatingRail) ---------- */

function Rail({ groups, setupOk }) {
  const isActive = useIsActive();
  return (
    <aside data-testid="floating-rail" aria-label="Clara Campaigns"
      className="hidden lg:flex fixed left-6 top-0 bottom-0 my-auto h-fit z-[60] w-16 rounded-[32px] clara-rail max-h-[calc(100dvh-48px)] flex-col items-center gap-0.5 px-2.5 py-3 overflow-y-auto overflow-x-hidden scrollbar-hide">
      <div className="mb-2 flex justify-center"><WorkspaceSwitcher /></div>
      {groups.map((group, gi) => (
        <Fragment key={gi}>
          {gi > 0 && <span className="my-1.5 h-px w-5 shrink-0 bg-slate-200 clara-rail-divider" />}
          {group.map((item) => {
            const active = isActive(item.to);
            const Icon = item.icon;
            return (
              <Tooltip key={item.to}>
                <TooltipTrigger asChild>
                  <NavLink to={item.to} aria-label={item.label} data-testid={`nav-${item.to.slice(1)}`}
                    className={`relative w-[42px] h-[42px] shrink-0 rounded-full flex items-center justify-center transition-colors duration-200 ${active ? "text-white is-active" : "text-slate-500 hover:text-slate-900 hover:bg-slate-100"}`}>
                    {active && (
                      <motion.span layoutId="rail-active" className="absolute inset-0 rounded-full bg-slate-900 shadow-lg shadow-slate-900/25 clara-rail-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }} />
                    )}
                    <Icon className="relative w-[19px] h-[19px]" weight="regular" />
                    {setupOk[item.to] && (
                      <span data-testid={`nav-check-${item.to.slice(1)}`}
                        className="absolute -top-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-[#7380b6] text-white flex items-center justify-center ring-2 ring-white clara-rail-badge">
                        <Check className="h-2.5 w-2.5" strokeWidth={3} />
                      </span>
                    )}
                  </NavLink>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={14} className="z-[90] rounded-xl px-3 py-1.5 text-[13px] font-semibold clara-tip">
                  {item.label}{setupOk[item.to] ? " · set up" : ""}
                </TooltipContent>
              </Tooltip>
            );
          })}
        </Fragment>
      ))}
    </aside>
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
            className={`relative flex shrink-0 items-center gap-1.5 h-9 px-3.5 rounded-[18px] text-sm font-medium whitespace-nowrap ${active ? "bg-slate-900 text-white clara-rail-pill is-active" : "text-slate-600 hover:text-slate-900"}`}>
            <Icon className="h-4 w-4" weight="regular" />
            {label}
            {setupOk[to] && <Check className="h-3.5 w-3.5 text-[#7380B6]" strokeWidth={2.5} />}
          </NavLink>
        );
      })}
    </nav>
  );
}

/* ---------- Workspace switcher (Clara's RailSwitcher) ---------- */

function WorkspaceSwitcher() {
  const { companies, activeCompany, setActiveCompany, loadCompanies } = useAuth();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [switching, setSwitching] = useState(false);
  const current = companies.find((c) => c.id === activeCompany);

  const switchTo = (id) => {
    if (id === activeCompany) return;
    setActiveCompany(id);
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
    <>
      <ProgressOverlay open={switching} title="Switching workspace"
        subtitle={`Loading ${current?.name || "your workspace"}…`}
        steps={["Loading campaigns", "Loading contacts", "Refreshing dashboard"]}
        stepMs={500} onComplete={() => window.location.reload()} />
      <DropdownMenu onOpenChange={(o) => !o && setAdding(false)}>
        <DropdownMenuTrigger asChild>
          <button type="button" data-testid="workspace-switcher" aria-label={`Switch: ${current?.name || "Workspace"}`}
            className="relative w-[46px] h-[46px] rounded-[15px] flex items-center justify-center transition-transform active:scale-95 bg-slate-100 clara-logo-tile">
            <img src="/clara-mark.png" alt="" className="h-6 w-auto object-contain" />
            <span className="absolute -right-1 -bottom-1 w-4 h-4 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center ring-2 ring-white clara-switch-dot">
              <ChevronDown className="w-2.5 h-2.5" strokeWidth={3} />
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" sideOffset={18}
          className="w-72 max-h-[70vh] overflow-y-auto rounded-3xl border-slate-200 bg-white p-2 shadow-[0_24px_60px_rgba(15,23,42,0.2)]">
          <div className="px-3 pt-1.5 pb-2 text-[11px] font-semibold text-slate-400 tracking-wider">WORKSPACES</div>
          {companies.map((c) => (
            <DropdownMenuItem key={c.id} data-testid={`workspace-${c.id}`} onSelect={() => switchTo(c.id)}
              className={`cursor-pointer rounded-2xl px-3 py-2 ${c.id === activeCompany ? "bg-slate-100 text-slate-900 font-medium" : "text-slate-600 focus:text-slate-900 focus:bg-slate-100"}`}>
              <span className="w-8 h-8 mr-2.5 rounded-xl bg-slate-100 flex items-center justify-center shrink-0 text-[11px] font-bold text-slate-600">{initials(c.name)}</span>
              <span className="flex flex-col min-w-0 flex-1">
                <span className="text-sm font-semibold text-slate-900 truncate">{c.name}</span>
                <span className="text-xs text-slate-400 truncate">
                  {c.role && c.role !== "owner" ? `${c.role_label} · ` : ""}{c.campaigns} campaigns{c.contacts != null ? ` · ${c.contacts} contacts` : ""}
                </span>
              </span>
              {c.id === activeCompany && <Check className="w-3.5 h-3.5 ml-auto text-[#7380b6] flex-shrink-0" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator className="bg-slate-100" />
          {adding ? (
            <div className="flex items-center gap-2 p-1" onKeyDown={(e) => e.stopPropagation()}>
              <input autoFocus data-testid="new-company-input" value={name} onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") addCompany(); if (e.key === "Escape") setAdding(false); }}
                placeholder="Company name" className="flex-1 min-w-0 h-10 text-sm border border-slate-200 rounded-full px-3.5 outline-none" />
              <button data-testid="confirm-add-company" onClick={addCompany} aria-label="Add"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white"><Check className="h-4 w-4" /></button>
              <button onClick={() => setAdding(false)} aria-label="Cancel"
                className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </div>
          ) : (
            <DropdownMenuItem data-testid="add-company-btn" onSelect={(e) => { e.preventDefault(); setAdding(true); }} className={`${MENU_ITEM} px-3 py-2.5`}>
              <span className="w-8 h-8 mr-2.5 rounded-xl border border-dashed border-slate-300 flex items-center justify-center shrink-0"><Plus className="w-4 h-4" /></span>
              Add company
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/* ---------- Dock (Clara's ProfileDock) ---------- */

function Avatar({ user, className = "" }) {
  const av = avatarUrl(user);
  const [broken, setBroken] = useState(false);
  const initials = (user?.name || "?").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  if (av && !broken) return <img src={av} alt="" onError={() => setBroken(true)} className={`w-full h-full rounded-full object-cover ${className}`} />;
  return <>{initials}</>;
}

function Dock() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [theme, , mode, setMode] = useTheme();
  const plan = user?.license?.plan || "free";
  const cycleTheme = () => setMode(mode === "auto" ? "light" : mode === "light" ? "dark" : "auto");
  const ThemeIcon = mode === "auto" ? CircleHalfTilt : mode === "light" ? Sun : Moon;
  const next = nextChange();
  const presence = useKoodhPresence();
  const linked = !!presence?.linked;
  const shown = linked ? shownStatus(presence.status) : null;
  const [menuOpen, setMenuOpen] = useState(false);
  const pick = (status) => setPresence({ status }).catch((e) => toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Could not change your status"));

  return (
    <div className="fixed bottom-6 right-6 z-[60] clara-dock-in flex flex-col items-center gap-3" data-testid="profile-dock">
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button type="button" data-testid="user-menu-btn" aria-label={user?.name ? `Profile: ${user.name}` : "Profile"}
            className="relative w-14 h-14 rounded-full border-4 border-white bg-slate-900 text-white text-[15px] font-semibold flex items-center justify-center shadow-[0_18px_40px_rgba(15,23,42,0.22)] transition-transform hover:scale-105 active:scale-95 clara-dock-avatar">
            <Avatar user={user} />
            <span className={`absolute right-[-3px] bottom-[-3px] w-3.5 h-3.5 rounded-full ${shown ? shown.dot : "bg-emerald-500"} ring-[3px] ring-white clara-presence-ring`} data-testid="presence-dot" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" sideOffset={12} className="w-64 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg">
          {linked && (
            <>
              <StatusSection status={presence.status} focus={presence.focus} onPick={pick} note="Also in Clara, VDC and Noxdock"
                onFocus={() => { setMenuOpen(false); setTimeout(openFocus, 80); }} />
              <DropdownMenuSeparator className="bg-slate-100" />
            </>
          )}
          <div className="px-3 py-2.5 flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-slate-900 text-white font-semibold flex items-center justify-center overflow-hidden shrink-0 clara-dock-avatar border-0">
              <Avatar user={user} />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 truncate">{user?.name}</p>
              <p className="text-xs text-slate-400 truncate">{user?.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 px-3 pb-2">
            <span className="h-6 px-2.5 inline-flex items-center rounded-full bg-[#7380b6]/10 text-[#5f6ca3] text-[11px] font-semibold capitalize">{plan} plan</span>
            <span className="h-6 px-2.5 inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold"><Lock className="h-3 w-3" /> 2FA</span>
          </div>
          <DropdownMenuSeparator className="bg-slate-100" />
          <DropdownMenuItem data-testid="menu-account" onSelect={() => navigate("/settings")} className={MENU_ITEM}>
            <UserCircleGear className="w-4 h-4 mr-2" /> Account &amp; Security
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="menu-plans" onSelect={() => navigate("/plans")} className={MENU_ITEM}>
            <CrownSimple className="w-4 h-4 mr-2" /> Plans &amp; billing
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="theme-toggle" onSelect={(e) => { e.preventDefault(); cycleTheme(); }} className={MENU_ITEM}>
            <ThemeIcon className="w-4 h-4 mr-2" />
            <span className="flex-1">Theme</span>
            <span className="text-xs text-slate-400 ml-3">{mode === "auto" && next ? `Auto · ${theme === "light" ? "dark" : "light"} at ${formatTime(next)}` : THEME_LABELS[mode]}</span>
          </DropdownMenuItem>
          <DropdownMenuItem data-testid="brand-menu-koodh-clara" onSelect={() => window.open("https://clr.koodh.com", "_blank", "noopener")} className={MENU_ITEM}>
            <ArrowSquareOut className="w-4 h-4 mr-2" /> Koodh Clara
          </DropdownMenuItem>
          <DropdownMenuSeparator className="bg-slate-100" />
          <DropdownMenuItem data-testid="logout-btn" onSelect={logout} className="cursor-pointer rounded-xl text-[#7380b6] focus:text-[#5f6ca3] focus:bg-[#7380b6]/10">
            <SignOut className="w-4 h-4 mr-2" /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/* ---------- Notices (Clara's announcement pill) ---------- */

function SetupNotice({ id, testid, title, children, onClick, onClose }) {
  return (
    <motion.div layout initial={{ y: -12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0, height: 0, marginTop: 0 }}
      transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }} data-testid={testid}
      className="relative w-full rounded-full bg-white clara-soft shadow-[0_18px_50px_rgba(16,24,40,0.16)] pl-2 pr-2 py-2 flex items-center gap-3 hover:z-20 focus-within:z-20">
      <span className="shrink-0 h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 bg-amber-100 text-amber-800">
        <WarningCircle className="w-3.5 h-3.5" /> Heads up
      </span>
      <div className="group/ann min-w-0 flex-1 outline-none" tabIndex={0}>
        <p className="text-[13px] text-slate-800 truncate">
          <span className="font-semibold">{title}</span> <span className="text-slate-500">— {children}</span>
        </p>
        {/* Full text on hover or keyboard focus, as in Clara: the line above can be cut off. */}
        <div role="tooltip"
          className="pointer-events-none absolute z-10 left-0 right-0 top-full mt-2 rounded-3xl bg-white clara-soft shadow-[0_18px_50px_rgba(16,24,40,0.18)] px-5 py-4 text-[13px] leading-relaxed text-slate-800 opacity-0 -translate-y-1 transition-[opacity,transform] duration-200 group-hover/ann:opacity-100 group-hover/ann:translate-y-0 group-focus/ann:opacity-100 group-focus/ann:translate-y-0">
          <div className="font-semibold text-slate-900">{title}</div>
          <div className="mt-1 text-slate-600">{children}</div>
        </div>
      </div>
      <button type="button" onClick={onClick} className="shrink-0 h-8 px-3 rounded-full bg-slate-900 text-white text-xs font-medium inline-flex items-center gap-1 clara-rail-pill is-active">
        Set up <ChevronRight className="w-3 h-3" />
      </button>
      <button type="button" onClick={() => onClose(id)} aria-label="Close" data-testid={`${testid}-close`}
        className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100"><X className="w-4 h-4" /></button>
    </motion.div>
  );
}

/* ---------- Page header (as in Clara) ---------- */

/** Title and one line of context on the left; view switches, secondary buttons and the main action on the right. */
export function PageHeader({ title, subtitle, actions, children }) {
  return (
    <div className="mb-7 clara-rise" data-testid="page-header">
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

// Shared between page changes, so the layout doesn't fetch the same setup state on every page.
const SETUP_CACHE = { key: null, smtp: null, apiCfg: null, branding: null };

export default function AppLayout({ children, title, subtitle, actions, wide }) {
  const { user, can } = useAuth();
  const sendingHead = useSendingHead();
  const navigate = useNavigate();
  const location = useLocation();
  const [smtp, setSmtp] = useState(null);
  const [apiCfg, setApiCfg] = useState(null);
  const [branding, setBranding] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [closed, setClosed] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem("clara_notices_closed") || "[]"); } catch { return []; }
  });
  const closeNotice = (id) => {
    const next = [...new Set([...closed, id])];
    setClosed(next);
    try { sessionStorage.setItem("clara_notices_closed", JSON.stringify(next)); } catch { /* private mode */ }
  };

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

  // Setup state for the notices and menu checks: fetched quietly, once per workspace,
  // and again only after you save one of those settings (not on every page you open).
  const { activeCompany } = useAuth();
  useEffect(() => {
    const load = (force) => {
      const key = activeCompany || "-";
      if (!force && SETUP_CACHE.key === key) {
        setSmtp(SETUP_CACHE.smtp); setApiCfg(SETUP_CACHE.apiCfg); setBranding(SETUP_CACHE.branding);
        return;
      }
      SETUP_CACHE.key = key;
      api.get("/company/smtp", BG).then((r) => { SETUP_CACHE.smtp = r.data; setSmtp(r.data); }).catch(() => {});
      api.get("/subscribe/settings", BG).then((r) => { SETUP_CACHE.apiCfg = r.data; setApiCfg(r.data); }).catch(() => {});
      api.get("/company/branding", BG).then((r) => { SETUP_CACHE.branding = r.data; setBranding(r.data); }).catch(() => {});
    };
    load(false);
    const changed = () => load(true);
    window.addEventListener("clara-settings-changed", changed);
    return () => window.removeEventListener("clara-settings-changed", changed);
  }, [activeCompany]);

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
  // Setup notices only for people who may fix them.
  if (smtp && !smtp.configured && can("manage") && location.pathname !== "/integrations" && !closed.includes("smtp")) {
    notices.push(
      <SetupNotice key="smtp" id="smtp" onClose={closeNotice} testid="simulation-banner" title="Simulation mode" onClick={() => navigate("/integrations")}>
        No mail server is set up yet, so campaigns are only previewed. Tracking and analytics still work.
      </SetupNotice>
    );
  }
  if (apiCfg && !apiCfg.website && can("manage") && !["/developers", "/plans"].includes(location.pathname) && !closed.includes("api")) {
    notices.push(
      <SetupNotice key="api" id="api" onClose={closeNotice} testid="api-warning-banner" title="Subscribe form not linked" onClick={() => navigate("/developers")}>
        Add your website so people can subscribe from it.
      </SetupNotice>
    );
  }

  return (
    <TooltipProvider delayDuration={120}>
    <div className="h-screen flex flex-col overflow-hidden clara-canvas-bg text-[var(--clara-text)] lg:pl-[104px]" style={{ height: "100dvh" }}>
      {user && user.role !== "admin" && user.onboarded !== true && <Onboarding />}
      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
      <Rail groups={groups} setupOk={setupOk} />

      {/* Top bar, as in Clara: logo lockup, current page, round buttons on the right */}
      <nav className="h-20 flex-shrink-0 relative z-30 clara-topbar" data-testid="workspace-topbar">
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
            <HelpButton />
            <button data-testid="global-search-btn" onClick={() => setSearchOpen(true)} title="Search (⌘K)" aria-label="Search"
              className="w-12 h-12 rounded-full bg-white clara-soft flex items-center justify-center transition-all hover:scale-105">
              <MagnifyingGlass className="w-[18px] h-[18px] text-slate-500" weight="regular" />
            </button>
          </div>
        </div>
      </nav>

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden" data-testid="main-content-panel">
      <div className={`px-4 sm:px-8 pt-2 pb-32 ${wide === false ? "max-w-[1080px] mx-auto" : ""}`}>
        <MobileNav items={flat} setupOk={setupOk} />
        <main key={location.pathname} className="clara-page-in min-w-0">
          {(title || subtitle || actions) && <PageHeader title={title} subtitle={subtitle} actions={actions} />}
          {children}
        </main>
      </div>
      </div>

      {/* Notices float at the top centre and stack under each other, exactly where Clara shows its announcements */}
      <div className="fixed z-40 top-3 left-1/2 -translate-x-1/2 w-[calc(100vw-32px)] max-w-xl flex flex-col gap-2 pointer-events-none [&>*]:pointer-events-auto empty:hidden"
        data-testid="setup-notices">
        <AnimatePresence initial={false}>{notices}</AnimatePresence>
      </div>
      <McpChatHead extraHeads={sendingHead.head} />
      {sendingHead.panel}
      <SupportCenter />
      <Tour />
      <Dock />
      <KoodhSupportLayer />
    </div>
    </TooltipProvider>
  );
}

/* Koodh Support accounts (linked in Noxdock): focus mode and the Koodh Support Queue bar, the same as in Clara. */
function KoodhSupportLayer() {
  const { user } = useAuth();
  const presence = useKoodhPresence();
  const [open, setOpen] = useState(false);
  useEffect(() => onOpenFocus(() => setOpen(true)), []);
  const loadBar = useCallback(() => api.get("/noxdock/queue").then(({ data }) => data), []);
  if (!presence?.linked) return null;
  return (
    <>
      <FocusSetup open={open} onClose={() => setOpen(false)} status={presence.status} focus={presence.focus} name={user?.name}
        onStart={(s) => setPresence({ status: "focus", focus_minutes: s.focus_minutes })} onStop={() => setPresence({ status: "online" })} />
      <KoodhQueueBar load={loadBar} open={(path, base) => window.open(`${(base || "https://noxdock.com").replace(/\/$/, "")}${path}`, "noxdock", "noopener")} />
    </>
  );
}

export function PrimaryButton({ children, onClick, testid, icon, ...props }) {
  return <HeaderButton primary testid={testid} onClick={onClick} icon={icon} {...props}>{children}</HeaderButton>;
}
