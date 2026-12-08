import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/context/AuthContext";
import api, { formatApiErrorDetail } from "@/lib/api";
import { ClaraMark } from "@/components/Logo";
import { ProgressOverlay } from "@/components/ProgressOverlay";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

export const PASSWORD_MIN = 10;

// Lines that rotate on the brand panel next to the form, as on Clara's sign-in page.
const HIGHLIGHTS = [
  { title: "Newsletters, made easy.", text: "Build campaigns from blocks and send them to every list in one go." },
  { title: "Know what lands.", text: "Opens, clicks and unsubscribes per campaign, per day." },
  { title: "Your audience, organised.", text: "Contacts, categories and a subscribe form for your own website." },
  { title: "On brand, every time.", text: "Logo, colours and footer applied to each email automatically." },
  { title: "Safe by default.", text: "Two-step sign-in for everyone and sending through your own Microsoft 365." },
];

const swap = {
  initial: { opacity: 0, y: 14, filter: "blur(4px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] } },
  exit: { opacity: 0, y: -10, filter: "blur(4px)", transition: { duration: 0.2 } },
};

const H1 = "font-display text-[34px] leading-tight font-semibold tracking-[-0.02em] text-[var(--clara-text)]";
const LEAD = "text-[var(--clara-muted)] mt-1.5 mb-9 text-[15px]";
const BACK = "text-[13px] text-[var(--clara-muted)] hover:text-[var(--clara-text)] mb-8 transition-colors";

function SubmitButton({ loading, disabled, testid, children, busyText }) {
  return (
    <button type="submit" data-testid={testid} disabled={loading || disabled}
      className="w-full h-12 mt-2 rounded-2xl bg-[#5F6CA6] hover:bg-[#545F96] text-white text-[15px] font-medium flex items-center justify-center gap-2 disabled:opacity-60 disabled:pointer-events-none">
      {loading ? <><Loader2 className="h-4 w-4 animate-spin" />{busyText}</> : children}
    </button>
  );
}

/** Check mark that draws itself. */
const DrawnCheck = () => (
  <svg viewBox="0 0 52 52" className="w-14 h-14" aria-hidden="true">
    <motion.circle cx="26" cy="26" r="24" fill="none" stroke="#10b981" strokeWidth="2.5"
      initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 0.6, ease: "easeOut" }} />
    <motion.path d="M15 27 l7 7 l15 -16" fill="none" stroke="#10b981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
      initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4, delay: 0.5, ease: "easeOut" }} />
  </svg>
);

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState("login");
  const [step, setStep] = useState("credentials");
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ email: "", password: "", name: "" });
  const [mfa, setMfa] = useState({ token: "", code: "", setup: false, qr: "", secret: "" });
  const [welcome, setWelcome] = useState(false);
  const [pendingAuth, setPendingAuth] = useState(null);
  const [forgotEmail, setForgotEmail] = useState("");
  const [highlight, setHighlight] = useState(0);

  useEffect(() => {
    document.title = step === "mfa" ? "Clara Campaigns | Verification" : "Clara Campaigns | Sign in";
  }, [step]);

  useEffect(() => {
    const id = setInterval(() => setHighlight((i) => (i + 1) % HIGHLIGHTS.length), 4200);
    return () => clearInterval(id);
  }, []);

  const submitCredentials = async (e) => {
    e.preventDefault();
    if (mode === "register" && form.password.length < PASSWORD_MIN) {
      toast.error(`Choose a password of at least ${PASSWORD_MIN} characters`);
      return;
    }
    setLoading(true);
    try {
      if (mode === "register") {
        await api.post("/auth/register", form);
        toast.success("Account created. Please sign in.");
        setMode("login");
        setForm({ ...form, name: "" });
        return;
      }
      const { data } = await api.post("/auth/login", { email: form.email, password: form.password });
      if (data.mfa_setup_required) {
        setMfa({ token: data.mfa_token, code: "", setup: true, qr: data.qr, secret: data.secret });
        setStep("mfa");
      } else if (data.mfa_required) {
        setMfa({ token: data.mfa_token, code: "", setup: false, qr: "", secret: "" });
        setStep("mfa");
      }
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    } finally {
      setLoading(false);
    }
  };

  const submitMfa = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { data } = await api.post("/auth/mfa/verify", { mfa_token: mfa.token, code: mfa.code });
      setPendingAuth({ user: data.user });
      setWelcome(true);
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    } finally {
      setLoading(false);
    }
  };

  const submitForgot = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post("/auth/forgot-password", { email: forgotEmail });
      setStep("sent");
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    } finally {
      setLoading(false);
    }
  };

  const backToLogin = () => { setStep("credentials"); setForgotEmail(""); };
  const view = step === "credentials" ? mode : step;
  const current = HIGHLIGHTS[highlight];

  return (
    <div className="min-h-screen clara-canvas-bg flex items-stretch p-3 sm:p-4" data-testid="login-page">
      <ProgressOverlay
        open={welcome}
        title="Welcome to Clara"
        subtitle="Setting things up for you…"
        steps={[
          "Logging in to Clara…",
          "Making a secure connection to the Clara Datacenter…",
          "Connecting to the Clara services…",
          "Preparing your workspace to show all the data…",
        ]}
        onComplete={async () => {
          if (pendingAuth) await login(pendingAuth.user);
          navigate("/dashboard");
        }}
      />

      <div className="w-full grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-3 sm:gap-4">
        {/* Brand panel */}
        <div className="relative hidden lg:flex flex-col justify-between overflow-hidden rounded-[32px] clara-aurora p-10 xl:p-14">
          <div className="flex items-center gap-3" data-testid="login-logo-wrapper">
            <ClaraMark size={26} />
            <span className="h-6 w-px bg-[var(--clara-text)] opacity-15" />
            <span className="font-display text-lg font-bold text-[var(--clara-text)] tracking-tight">
              Clara <span className="font-medium text-[var(--clara-muted)]">Campaigns</span>
            </span>
          </div>

          <div className="max-w-md">
            <AnimatePresence mode="wait">
              <motion.div key={highlight} {...swap}>
                <p className="font-display text-[44px] xl:text-[52px] leading-[1.02] font-semibold tracking-[-0.03em] text-[var(--clara-text)]">{current.title}</p>
                <p className="mt-4 text-[17px] text-[var(--clara-soft-text)] leading-relaxed">{current.text}</p>
              </motion.div>
            </AnimatePresence>
            <div className="mt-8 flex gap-1.5">
              {HIGHLIGHTS.map((_, i) => (
                <button key={i} type="button" onClick={() => setHighlight(i)} aria-label={`Show highlight ${i + 1}`}
                  className={`h-1.5 rounded-full transition-all duration-500 ${i === highlight ? "w-8 bg-[#7380b6]" : "w-1.5 bg-[#7380b6]/30 hover:bg-[#7380b6]/60"}`} />
              ))}
            </div>
          </div>

          <p className="text-[12px] text-[var(--clara-muted)]">© {new Date().getFullYear()} Koodh · campaigns.koodh.com</p>

          <motion.span aria-hidden="true" className="absolute -right-24 -bottom-24 w-[420px] h-[420px] rounded-full border border-white/50"
            animate={{ scale: [1, 1.06, 1], rotate: [0, 8, 0] }} transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }} />
          <motion.span aria-hidden="true" className="absolute -right-6 -bottom-6 w-[260px] h-[260px] rounded-full border border-white/60"
            animate={{ scale: [1, 1.08, 1] }} transition={{ duration: 10, repeat: Infinity, ease: "easeInOut", delay: 1 }} />
        </div>

        {/* Form */}
        <div data-testid="login-card"
          className="flex items-center justify-center rounded-[32px] bg-[var(--clara-surface)] px-6 py-12 sm:px-12">
          <div className="w-full max-w-[380px]">
            <div className="lg:hidden mb-10 flex items-center gap-3">
              <ClaraMark size={22} />
              <span className="font-display text-lg font-bold text-[var(--clara-text)] tracking-tight">
                Clara <span className="font-medium text-[var(--clara-muted)]">Campaigns</span>
              </span>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              {(view === "login" || view === "register") && (
                <motion.div key={view} {...swap}>
                  <h1 className={H1}>{view === "login" ? "Welcome back" : "Create account"}</h1>
                  <p className={LEAD}>{view === "login" ? "Sign in to continue to Clara Campaigns." : "Start sending newsletters with Clara."}</p>
                  <form onSubmit={submitCredentials} className="space-y-5">
                    {view === "register" && (
                      <Field label="Name" id="name" testid="name-input" type="text" autoComplete="name" value={form.name}
                        onChange={(v) => setForm({ ...form, name: v })} placeholder="Jane Doe" />
                    )}
                    <Field label="Email" id="email" testid="email-input" type="email" autoComplete="email" value={form.email}
                      onChange={(v) => setForm({ ...form, email: v })} placeholder="you@example.com" />
                    <Field label="Password" id="password" testid="password-input" type="password"
                      autoComplete={view === "login" ? "current-password" : "new-password"} value={form.password}
                      onChange={(v) => setForm({ ...form, password: v })} placeholder="••••••••"
                      minLength={view === "register" ? PASSWORD_MIN : undefined}
                      hint={view === "register" ? `At least ${PASSWORD_MIN} characters.` : null}
                      aside={view === "login" && (
                        <button type="button" data-testid="forgot-password-link" onClick={() => { setForgotEmail(form.email); setStep("forgot"); }}
                          className="text-[13px] text-[var(--clara-muted)] hover:text-[var(--clara-link)] transition-colors">
                          Forgot password?
                        </button>
                      )} />
                    <SubmitButton loading={loading} testid="submit-credentials-btn" busyText={view === "login" ? "Signing in…" : "Creating account…"}>
                      {view === "login" ? "Sign in" : "Register"}
                    </SubmitButton>
                  </form>
                  <p className="text-[13px] text-[var(--clara-muted)] mt-8 text-center">
                    {view === "login" ? "Don't have an account?" : "Already have an account?"}{" "}
                    <button type="button" data-testid="toggle-mode-btn" onClick={() => setMode(view === "login" ? "register" : "login")}
                      className="clara-link font-medium">
                      {view === "login" ? "Register" : "Sign in"}
                    </button>
                  </p>
                </motion.div>
              )}

              {view === "forgot" && (
                <motion.div key="forgot" {...swap}>
                  <button type="button" onClick={backToLogin} className={BACK} data-testid="forgot-back-btn">← Back to sign in</button>
                  <h1 className={H1}>Forgot password</h1>
                  <p className={LEAD}>Enter your email and we'll send you a secure reset link.</p>
                  <form onSubmit={submitForgot} className="space-y-5">
                    <Field label="Email" id="forgot-email" testid="forgot-email-input" type="email" autoComplete="email" value={forgotEmail}
                      onChange={setForgotEmail} placeholder="you@example.com" autoFocus />
                    <SubmitButton loading={loading} testid="send-reset-btn" busyText="Sending…">Send reset link</SubmitButton>
                  </form>
                </motion.div>
              )}

              {view === "sent" && (
                <motion.div key="sent" {...swap} data-testid="forgot-success-message">
                  <DrawnCheck />
                  <h1 className={`mt-6 ${H1}`}>Check your inbox</h1>
                  <p className="text-[var(--clara-muted)] mt-2 text-[15px] leading-relaxed">
                    If an account exists for <span className="font-medium text-[var(--clara-text)]">{forgotEmail}</span>, a reset link is on its way.
                    The link works for one hour.
                  </p>
                  <button type="button" onClick={backToLogin} data-testid="forgot-back-to-login-btn"
                    className="w-full h-12 mt-9 rounded-2xl bg-[var(--clara-raised)] text-[var(--clara-text)] text-[15px] font-medium hover:opacity-90">
                    Back to sign in
                  </button>
                </motion.div>
              )}

              {view === "mfa" && (
                <motion.div key="mfa" {...swap}>
                  <button type="button" onClick={backToLogin} className={BACK}>← Back</button>
                  <h1 className={H1}>{mfa.setup ? "Set up two-step sign-in" : "Two-step check"}</h1>
                  <p className={LEAD.replace("mb-9", "mb-7")}>
                    {mfa.setup
                      ? "Scan the QR code with your authenticator app (Microsoft or Google Authenticator) and enter the 6-digit code."
                      : "Enter the 6-digit code from your authenticator app."}
                  </p>
                  {mfa.setup && (
                    <div className="mb-7 flex flex-col items-center clara-well p-5">
                      <img src={mfa.qr} alt="QR code" data-testid="mfa-qr" className="h-44 w-44 rounded-2xl p-2 bg-white" />
                      <div className="mt-3 text-[11px] text-[var(--clara-muted)]">Or enter this key manually</div>
                      <code className="mt-1 text-xs font-mono text-[var(--clara-soft-text)] break-all text-center">{mfa.secret}</code>
                    </div>
                  )}
                  <form onSubmit={submitMfa} className="space-y-5">
                    <div className="space-y-2">
                      <label htmlFor="totp" className="block text-sm font-medium text-[var(--clara-soft-text)]">Authenticator code</label>
                      <input id="totp" data-testid="mfa-code-input" inputMode="numeric" pattern="[0-9]*" maxLength={6} autoComplete="one-time-code"
                        value={mfa.code} autoFocus required placeholder="000000"
                        onChange={(e) => setMfa({ ...mfa, code: e.target.value.replace(/\D/g, "") })}
                        className="w-full h-12 px-4 rounded-2xl border border-[var(--clara-line-strong)] text-center text-2xl tracking-[0.5em] font-mono" />
                    </div>
                    <SubmitButton loading={loading} disabled={mfa.code.length !== 6} testid="verify-mfa-btn" busyText="Verifying…">
                      {mfa.setup ? "Activate & sign in" : "Verify"}
                    </SubmitButton>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, id, testid, type, value, onChange, placeholder, autoComplete, autoFocus, minLength, hint, aside }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm font-medium text-[var(--clara-soft-text)]">{label}</label>
        {aside}
      </div>
      <input id={id} data-testid={testid} type={type} value={value} required autoComplete={autoComplete} autoFocus={autoFocus}
        minLength={minLength} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="w-full h-12 px-4 rounded-2xl border border-[var(--clara-line-strong)] text-[15px]" />
      {hint && <p className="text-xs text-[var(--clara-muted)]">{hint}</p>}
    </div>
  );
}
