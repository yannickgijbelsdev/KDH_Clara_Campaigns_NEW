import { useEffect, useState } from "react";
import api from "@/lib/api";

/*
 * Your Koodh Support status in Campaigns — the same as in Clara, VDC and Noxdock, kept by Noxdock.
 * Only for accounts linked to a Noxdock colleague (`linked`); everyone else sees nothing of this.
 */
let state = null;
let timer = null;
const subs = new Set();
const emit = () => subs.forEach((f) => f(state));

export async function loadPresence() {
  try { const { data } = await api.get("/noxdock/presence"); state = data; emit(); } catch { /* not important */ }
}

export async function setPresence(patch) {
  const { data } = await api.put("/noxdock/presence", patch);
  state = data;
  emit();
  return data;
}

export function useKoodhPresence() {
  const [s, set] = useState(state);
  useEffect(() => {
    subs.add(set);
    if (!state) loadPresence();
    if (!timer) timer = setInterval(() => document.visibilityState === "visible" && loadPresence(), 30000);
    return () => { subs.delete(set); if (!subs.size) { clearInterval(timer); timer = null; } };
  }, []);
  return s;
}

const FOCUS_EVENT = "koodh:focus-setup";
export const openFocus = () => window.dispatchEvent(new Event(FOCUS_EVENT));
export function onOpenFocus(fn) {
  window.addEventListener(FOCUS_EVENT, fn);
  return () => window.removeEventListener(FOCUS_EVENT, fn);
}
