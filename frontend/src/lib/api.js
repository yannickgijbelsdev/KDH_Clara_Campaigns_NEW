import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

const api = axios.create({ baseURL: API, withCredentials: true });

let _pending = 0;
function _emitLoading() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("clara:loading", { detail: _pending > 0 }));
  }
}
function _start() { _pending += 1; _emitLoading(); }
function _stop() { _pending = Math.max(0, _pending - 1); _emitLoading(); }

// Background refreshes (polling) pass { background: true }: they never show the loading bar.
export const BG = { background: true };

api.interceptors.request.use((config) => {
  // The session lives only in an httpOnly cookie (withCredentials above).
  const company = localStorage.getItem("clara_company");
  if (company) config.headers["X-Company-Id"] = company;
  if (!config.background) _start();
  return config;
}, (error) => { if (!error?.config?.background) _stop(); return Promise.reject(error); });

api.interceptors.response.use(
  (res) => {
    if (!res.config?.background) _stop();
    // Saving a setup setting: let the layout refresh its notices (once, quietly).
    const m = (res.config?.method || "get").toLowerCase();
    if (m !== "get" && /\/(company\/(smtp|branding|logo)|subscribe\/settings)/.test(res.config?.url || "")) {
      window.dispatchEvent(new Event("clara-settings-changed"));
    }
    return res;
  },
  (error) => {
    if (!error.config?.background) _stop();
    const status = error.response?.status;
    const url = error.config?.url || "";
    const isAuthCall = url.includes("/auth/");
    if (status === 401 && !isAuthCall) {
      localStorage.removeItem("clara_company");
      if (typeof window !== "undefined" && window.location.pathname !== "/login") {
        window.location.assign("/login");
      }
    }
    return Promise.reject(error);
  }
);

export function formatApiErrorDetail(detail) {
  if (detail == null) return "Something went wrong. Please try again.";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail))
    return detail.map((e) => (e && typeof e.msg === "string" ? e.msg : JSON.stringify(e))).filter(Boolean).join(" ");
  if (detail && typeof detail.msg === "string") return detail.msg;
  return String(detail);
}

export default api;

/**
 * Run fn every `ms` while this tab is visible; once more when you come back to it.
 * Returns a stop function. Used for background refreshes only.
 */
export function pollWhileVisible(fn, ms) {
  let timer = null;
  const tick = () => { if (document.visibilityState === "visible") fn(); };
  const onVis = () => { if (document.visibilityState === "visible") fn(); };
  timer = setInterval(tick, ms);
  document.addEventListener("visibilitychange", onVis);
  return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVis); };
}
