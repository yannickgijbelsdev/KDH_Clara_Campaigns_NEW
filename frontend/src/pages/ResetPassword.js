import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import api, { formatApiErrorDetail } from "@/lib/api";
import { Wordmark } from "@/components/Logo";
import { PASSWORD_MIN } from "@/pages/Login";
import { Loader2, ShieldCheck, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token") || "";
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => { document.title = "Clara Campaigns | Reset password"; }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (pw.length < PASSWORD_MIN) return toast.error(`Password must be at least ${PASSWORD_MIN} characters`);
    if (pw !== pw2) return toast.error("Passwords do not match");
    setLoading(true);
    try {
      await api.post("/auth/reset-password", { token, password: pw });
      setDone(true);
      toast.success("Password updated");
    } catch (err) {
      toast.error(formatApiErrorDetail(err.response?.data?.detail));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-7 clara-canvas-bg px-6 py-10">
      <Wordmark product="Campaigns" size={24} />
      <div className="w-full max-w-[420px] clara-card rounded-[32px] p-8 sm:p-10 clara-fade-up">
        {!token ? (
          <div className="text-center">
            <p className="text-sm text-slate-600">This reset link is invalid or missing a token.</p>
            <button onClick={() => navigate("/login")} className="mt-4 text-rose-600 font-medium hover:underline text-sm">Back to sign in</button>
          </div>
        ) : done ? (
          <div className="text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto mb-3" />
            <h1 className="font-display text-2xl font-bold text-slate-900">Password updated</h1>
            <p className="text-sm text-slate-500 mt-1 mb-6">You can now sign in with your new password.</p>
            <button data-testid="goto-login-btn" onClick={() => navigate("/login")}
              className="w-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white font-semibold rounded-2xl h-12 transition-colors">Go to sign in</button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-1">
              <ShieldCheck className="h-6 w-6 text-[var(--clara-link)]" />
              <h1 className="font-display text-2xl font-bold text-slate-900">Set a new password</h1>
            </div>
            <p className="text-sm text-slate-500 mb-6">Choose a strong password of at least {PASSWORD_MIN} characters.</p>
            <form onSubmit={submit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">New password</label>
                <input data-testid="new-password-input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={PASSWORD_MIN} autoComplete="new-password"
                  className="w-full h-12 px-4 border border-slate-200 rounded-2xl text-sm outline-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Confirm password</label>
                <input data-testid="confirm-password-input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required autoComplete="new-password"
                  className="w-full h-12 px-4 border border-slate-200 rounded-2xl text-sm outline-none" />
              </div>
              <button data-testid="reset-submit-btn" disabled={loading}
                className="w-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white font-semibold rounded-2xl h-12 transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />} Update password
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
