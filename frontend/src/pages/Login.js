import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import api, { formatApiErrorDetail } from "@/lib/api";
import { Wordmark } from "@/components/Logo";
import { ProgressOverlay } from "@/components/ProgressOverlay";
import { ShieldCheck, Loader2, ArrowLeft } from "lucide-react";
import { toast } from "sonner";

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

  useEffect(() => {
    document.title = step === "mfa" ? "Clara Campaigns | Verification" : "Clara Campaigns | Sign in";
  }, [step]);

  const submitCredentials = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "register") {
        await api.post("/auth/register", form);
        toast.success("Account created. Please sign in.");
        setMode("login");
        setForm({ ...form, name: "" });
        setLoading(false);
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
      setPendingAuth({ token: data.access_token, user: data.user });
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
      toast.success("If an account exists for that email, a reset link has been sent.");
      setStep("credentials");
      setForgotEmail("");
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-7 px-6 py-10 bg-[#0B0D12] text-[#E8ECF4]">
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
          if (pendingAuth) await login(pendingAuth.token, pendingAuth.user);
          navigate("/dashboard");
        }}
      />

      <main className="w-full max-w-[420px] flex flex-col gap-7 clara-main">
      <div className="flex items-center justify-center">
        <Wordmark product="Campaigns" size={24} />
      </div>

      <div
        data-testid="login-card"
        className="w-full rounded-[28px] bg-[#161A22] shadow-[0_1px_2px_rgba(0,0,0,.2),0_16px_40px_rgba(0,0,0,.35)] p-8"
      >
        {step === "credentials" ? (
          <>
            <h1 className="text-[30px] font-bold tracking-[-0.03em] text-[#E8ECF4] mb-1">
              {mode === "login" ? "Welcome back" : "Create account"}
            </h1>
            <p className="text-sm text-[#8B95A7] mb-6">
              {mode === "login" ? "Sign in to access your dashboard" : "Start sending newsletters with Clara"}
            </p>
            <form onSubmit={submitCredentials} className="space-y-[18px]">
              {mode === "register" && (
                <Field label="Name" testid="name-input" type="text" value={form.name}
                  onChange={(v) => setForm({ ...form, name: v })} placeholder="John Doe" />
              )}
              <Field label="Email" testid="email-input" type="email" value={form.email}
                onChange={(v) => setForm({ ...form, email: v })} placeholder="you@example.com" />
              <Field label="Password" testid="password-input" type="password" value={form.password}
                onChange={(v) => setForm({ ...form, password: v })} placeholder="••••••••" />
              <button data-testid="submit-credentials-btn" disabled={loading}
                className="w-full h-[50px] bg-[#5F6CA6] hover:bg-[#6E7BB6] text-white text-[15px] font-semibold rounded-full transition-colors flex items-center justify-center gap-2 disabled:opacity-60 shadow-[0_12px_28px_rgba(95,108,166,.35)]">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === "login" ? "Sign in" : "Register"}
              </button>
            </form>
            {mode === "login" && (
              <div className="text-right mt-3">
                <button data-testid="forgot-password-link" onClick={() => setStep("forgot")}
                  className="text-[13px] clara-link font-medium">Forgot password?</button>
              </div>
            )}
            <p className="text-[13px] text-[#8B95A7] mt-6 text-center">
              {mode === "login" ? "Don't have an account?" : "Already have an account?"}{" "}
              <button data-testid="toggle-mode-btn" onClick={() => setMode(mode === "login" ? "register" : "login")}
                className="clara-link font-semibold">
                {mode === "login" ? "Register" : "Sign in"}
              </button>
            </p>
          </>
        ) : step === "forgot" ? (
          <>
            <button onClick={() => setStep("credentials")} className="text-sm text-slate-500 hover:text-slate-800 flex items-center gap-1 mb-6">
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            <h1 className="font-display text-2xl font-bold text-slate-900 mb-1">Reset password</h1>
            <p className="text-sm text-slate-500 mb-6">Enter your email and we'll send you a secure reset link.</p>
            <form onSubmit={submitForgot} className="space-y-4">
              <Field label="Email" testid="forgot-email-input" type="email" value={forgotEmail}
                onChange={(v) => setForgotEmail(v)} placeholder="you@example.com" />
              <button data-testid="send-reset-btn" disabled={loading}
                className="w-full h-[50px] bg-[#5F6CA6] hover:bg-[#6E7BB6] text-white text-[15px] font-semibold rounded-full transition-colors flex items-center justify-center gap-2 disabled:opacity-60 shadow-[0_12px_28px_rgba(95,108,166,.35)]">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />} Send reset link
              </button>
            </form>
          </>
        ) : (
          <>
            <button onClick={() => setStep("credentials")} className="text-sm text-slate-500 hover:text-slate-800 flex items-center gap-1 mb-6">
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            <div className="flex items-center gap-2 mb-1">
              <ShieldCheck className="h-6 w-6 text-[#AAB4E0]" />
              <h1 className="font-display text-2xl font-bold text-slate-900">Verification</h1>
            </div>
            {mfa.setup ? (
              <p className="text-sm text-slate-500 mb-5">
                Scan the QR code with your authenticator app (Google / Microsoft Authenticator) and enter the 6-digit code.
              </p>
            ) : (
              <p className="text-sm text-slate-500 mb-5">Enter the 6-digit code from your authenticator app.</p>
            )}

            {mfa.setup && (
              <div className="mb-5 flex flex-col items-center">
                <img src={mfa.qr} alt="QR code" data-testid="mfa-qr" className="h-44 w-44 rounded-2xl p-2 bg-[#ffffff]" />
                <div className="mt-2 text-[11px] text-slate-400">Or enter manually:</div>
                <code className="text-xs bg-slate-100 px-2 py-1 rounded font-mono text-slate-700 break-all">{mfa.secret}</code>
              </div>
            )}

            <form onSubmit={submitMfa} className="space-y-4">
              <input
                data-testid="mfa-code-input"
                inputMode="numeric"
                maxLength={6}
                value={mfa.code}
                onChange={(e) => setMfa({ ...mfa, code: e.target.value.replace(/\D/g, "") })}
                placeholder="000000"
                className="w-full h-14 text-center tracking-[0.5em] text-2xl font-mono font-semibold border border-[#2A3140] rounded-[28px] outline-none"
              />
              <button data-testid="verify-mfa-btn" disabled={loading || mfa.code.length !== 6}
                className="w-full h-[50px] bg-[#5F6CA6] hover:bg-[#6E7BB6] text-white text-[15px] font-semibold rounded-full transition-colors flex items-center justify-center gap-2 disabled:opacity-60 shadow-[0_12px_28px_rgba(95,108,166,.35)]">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {mfa.setup ? "Activate & sign in" : "Verify"}
              </button>
            </form>
          </>
        )}
      </div>
      <span className="text-center text-[13px] text-[#8B95A7]">campaigns.koodh.com · Koodh</span>
      </main>
    </div>
  );
}

function Field({ label, testid, type, value, onChange, placeholder }) {
  return (
    <div>
      <label className="block text-[13px] font-medium text-[#C3CAD6] mb-1.5">{label}</label>
      <input
        data-testid={testid}
        type={type}
        value={value}
        required
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full h-11 px-4 border border-[#2A3140] rounded-[22px] text-sm text-[#E8ECF4] outline-none"
      />
    </div>
  );
}
