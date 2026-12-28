import { createContext, useContext, useEffect, useState } from "react";
import api from "@/lib/api";
import { signedIn, signedOut } from "@/components/NoxdockSignIn";

const AuthContext = createContext(null);

// Older versions kept the session token in localStorage; it no longer belongs there.
try { localStorage.removeItem("clara_token"); } catch { /* storage unavailable */ }

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [companies, setCompanies] = useState([]);
  const [activeCompany, setActiveCompanyState] = useState(localStorage.getItem("clara_company") || null);

  const setActiveCompany = (id) => {
    localStorage.setItem("clara_company", id);
    setActiveCompanyState(id);
  };

  const loadCompanies = async () => {
    try {
      const { data } = await api.get("/companies");
      setCompanies(data);
      const stored = localStorage.getItem("clara_company");
      if (!stored || !data.find((c) => c.id === stored)) {
        if (data[0]) setActiveCompany(data[0].id);
      }
      return data;
    } catch {
      return [];
    }
  };

  const loadMe = async () => {
    try {
      const { data } = await api.get("/auth/me");
      setUser(data.user);
      signedIn();
      await loadCompanies();
    } catch {
      setUser(false);
    } finally {
      setReady(true);
    }
  };

  const refreshUser = async () => {
    try {
      const { data } = await api.get("/auth/me");
      setUser(data.user);
      return data.user;
    } catch { return null; }
  };

  useEffect(() => {
    // Ask the server: the session cookie is httpOnly, so the page can't see it.
    loadMe();
  }, []);

  const login = async (u) => {
    setUser(u);
    await loadCompanies();
  };

  const logout = async () => {
    signedOut();
    try { await api.post("/auth/logout"); } catch {}
    localStorage.removeItem("clara_company");
    setUser(false);
    setCompanies([]);
  };

  // Your role in the active workspace. The server checks every action too; this only hides what you can't do.
  const current = companies.find((c) => c.id === activeCompany);
  const role = current?.role || "owner";
  const rights = current?.rights || ["read", "contacts", "drafts", "edit", "send", "delete", "manage", "owner"];
  const can = (right) => rights.includes(right);

  return (
    <AuthContext.Provider value={{
      user, ready, login, logout, setUser, refreshUser,
      companies, activeCompany, setActiveCompany, loadCompanies,
      role, roleLabel: current?.role_label || "Owner", can,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
