import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";

/*
 * Page tour in Clara's spotlight style: the page dims, the element gets a
 * rounded cut-out with a soft periwinkle ring, and a card next to it explains
 * it. Steps without a target show a centred card (the page introduction).
 * Open it with startTour() from lib/useTour.js.
 */

const PAD = 8;
const GAP = 14;
const CARD_W = 340;

function rectOf(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 };
}

// Below, above, right or left of the element — whichever fits first.
function placeCard(rect, card) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const ch = card?.offsetHeight || 220;
  const clampX = (x) => Math.max(12, Math.min(x, vw - CARD_W - 12));
  const clampY = (y) => Math.max(12, Math.min(y, vh - ch - 12));
  const cx = rect.x + rect.w / 2 - CARD_W / 2;
  if (rect.y + rect.h + GAP + ch <= vh - 12) return { left: clampX(cx), top: rect.y + rect.h + GAP, side: "bottom" };
  if (rect.y - GAP - ch >= 12) return { left: clampX(cx), top: rect.y - GAP - ch, side: "top" };
  if (rect.x + rect.w + GAP + CARD_W <= vw - 12) return { left: rect.x + rect.w + GAP, top: clampY(rect.y), side: "right" };
  if (rect.x - GAP - CARD_W >= 12) return { left: rect.x - GAP - CARD_W, top: clampY(rect.y), side: "left" };
  return { left: clampX(cx), top: clampY(vh - ch - 24), side: "bottom" };
}

export default function Tour() {
  const [steps, setSteps] = useState(null);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const [pos, setPos] = useState(null);
  const card = useRef(null);
  const step = steps?.[i];

  const close = useCallback(() => { setSteps(null); setRect(null); setPos(null); }, []);

  useEffect(() => {
    const open = (e) => { setSteps(e.detail.steps); setI(0); };
    window.addEventListener("clara-tour", open);
    return () => window.removeEventListener("clara-tour", open);
  }, []);

  // Follow the element: scroll it into view, then keep the cut-out on it.
  useLayoutEffect(() => {
    if (!step) return undefined;
    const el = step.target ? document.querySelector(step.target) : null;
    if (!el) { setRect(null); return undefined; }
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    let raf = 0;
    let last = "";
    const tick = () => {
      const r = rectOf(el);
      const key = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`;
      if (key !== last) { last = key; setRect(r); }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [step]);

  useLayoutEffect(() => {
    if (!step) return;
    setPos(rect ? placeCard(rect, card.current) : null);
  }, [rect, step]);

  const next = useCallback(() => (i < steps.length - 1 ? setI(i + 1) : close()), [i, steps, close]);
  const back = useCallback(() => i > 0 && setI(i - 1), [i]);

  useEffect(() => {
    if (!steps) return undefined;
    const k = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); back(); }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [steps, next, back, close]);

  if (!steps || !step) return null;
  const last = i === steps.length - 1;
  const intro = !step.target;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const hole = rect || { x: vw / 2, y: vh / 2, w: 0, h: 0 };
  const spring = { type: "spring", stiffness: 260, damping: 32 };

  return createPortal(
    <div className="fixed inset-0 z-[200]" role="dialog" aria-modal="true" aria-label={step.title} data-testid="tour">
      {/* Dimmed page with a cut-out around the element */}
      <svg className="absolute inset-0 w-full h-full" onClick={close} aria-hidden="true">
        <defs>
          <mask id="clara-tour-hole">
            <rect width="100%" height="100%" fill="white" />
            <motion.rect fill="black" rx={16} initial={false} animate={{ x: hole.x, y: hole.y, width: hole.w, height: hole.h }} transition={spring} />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(15,23,42,0.55)" mask="url(#clara-tour-hole)" />
      </svg>

      {rect && (
        <motion.div className="absolute rounded-2xl pointer-events-none" initial={false}
          animate={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} transition={spring} data-testid="tour-spotlight">
          <div className="absolute inset-0 rounded-2xl border-2 border-[#7380b6]" />
          <motion.div className="absolute inset-0 rounded-2xl"
            animate={{ boxShadow: ["0 0 0 0 rgba(115,128,182,0.55)", "0 0 0 10px rgba(115,128,182,0)"] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut" }} />
        </motion.div>
      )}

      <AnimatePresence mode="wait">
        <motion.div key={i} ref={card}
          initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }}
          transition={{ duration: 0.18 }}
          className={`absolute bg-white rounded-[24px] clara-soft shadow-[0_30px_80px_rgba(16,24,40,0.28)] ${intro ? "p-7" : "p-5"}`}
          style={intro || !pos
            ? { width: Math.min(420, vw - 24), left: "50%", top: "50%", transform: "translate(-50%,-50%)" }
            : { width: CARD_W, left: pos.left, top: pos.top }}
          data-testid="tour-card">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-[11px] font-semibold text-[var(--clara-link)] tabular-nums" data-testid="tour-count">
              {intro && i === 0 ? "Tour" : `Step ${i + 1} of ${steps.length}`}
            </span>
            <button type="button" onClick={close} aria-label="Close tour" data-testid="tour-close"
              className="ml-auto w-8 h-8 -mr-1.5 -mt-1 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <X className="w-4 h-4" />
            </button>
          </div>
          <h3 className={`font-semibold text-slate-900 leading-snug ${intro ? "text-xl" : "text-[16px]"}`}>{step.title}</h3>
          <p className={`mt-1.5 text-slate-600 leading-relaxed ${intro ? "text-sm" : "text-[13.5px]"}`}>{step.body}</p>
          {step.tip && <p className="mt-2.5 rounded-xl bg-[#7380b6]/10 px-3 py-2 text-[12px] text-slate-700">{step.tip}</p>}

          <div className="mt-4 flex gap-1" aria-hidden="true">
            {steps.map((_, k) => (
              <span key={k} className={`h-1 flex-1 rounded-full transition-colors ${k <= i ? "bg-[#7380b6]" : "bg-slate-200"}`} />
            ))}
          </div>
          <div className="mt-4 flex items-center gap-2">
            {i === 0
              ? <button type="button" onClick={close} className="h-10 px-3 text-sm text-slate-500 hover:text-slate-900" data-testid="tour-skip">Skip tour</button>
              : <button type="button" onClick={back} className="h-10 px-4 rounded-full text-sm text-slate-700 hover:bg-slate-100" data-testid="tour-back">Back</button>}
            <span className="ml-auto text-[11px] text-slate-400 hidden sm:inline">← → to move · Esc to close</span>
            <button type="button" onClick={next} autoFocus data-testid="tour-next"
              className="h-10 px-5 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium">
              {last ? "Done" : intro && i === 0 ? "Show me" : "Next"}
            </button>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>,
    document.body,
  );
}
