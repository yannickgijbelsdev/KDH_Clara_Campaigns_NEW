import { getTourSteps } from "@/lib/tours";

/** Start the tour for this page. Returns false when there's no tour (or nothing of it is on screen). */
export function startTour(pathname) {
  const steps = getTourSteps(pathname);
  if (!steps) return false;
  // Skip steps whose element isn't there (for example a button your role doesn't have).
  const usable = steps.filter((s) => !s.target || document.querySelector(s.target));
  if (!usable.length || (usable.length === 1 && !usable[0].target && steps.length > 1)) return false;
  window.dispatchEvent(new CustomEvent("clara-tour", { detail: { steps: usable } }));
  return true;
}
