import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { useRotatingTip } from "@/lib/tips";

const ease = [0.2, 0.8, 0.2, 1];

/** Clara's chevron, drawing itself over and over: the loader. */
export function ClaraLoaderMark({ size = 56 }) {
  const reduce = useReducedMotion();
  return (
    <span className="relative inline-flex items-center justify-center" style={{ width: size * 1.6, height: size * 1.6 }} aria-hidden="true">
      <motion.span className="absolute inset-0 rounded-full"
        style={{ background: "radial-gradient(circle, rgba(115,128,182,0.40), rgba(115,128,182,0) 68%)" }}
        animate={reduce ? {} : { scale: [0.85, 1.1, 0.85], opacity: [0.6, 1, 0.6] }}
        transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }} />
      <svg width={size * 0.7} height={size} viewBox="0 0 350 481" fill="none" className="relative">
        <path d="M300 40L60 240.5L300 441" stroke="rgba(115,128,182,0.18)" strokeWidth="58" strokeLinecap="round" strokeLinejoin="round" />
        <motion.path d="M300 40L60 240.5L300 441" stroke="#7380b6" strokeWidth="58" strokeLinecap="round" strokeLinejoin="round"
          initial={{ pathLength: reduce ? 1 : 0 }}
          animate={reduce ? { pathLength: 1 } : { pathLength: [0, 1, 1, 0], pathOffset: [0, 0, 0, 1] }}
          transition={reduce ? undefined : { duration: 2.2, repeat: Infinity, ease: "easeInOut", times: [0, 0.45, 0.6, 1] }} />
      </svg>
    </span>
  );
}

/**
 * Full-screen overlay with Clara's loader, as in Clara: title, the step we're on
 * (one line), a progress bar and a tip. Calls onComplete after the last step.
 */
export function ProgressOverlay({ open, title, subtitle, steps, onComplete, stepMs = 850 }) {
  const [active, setActive] = useState(0);
  const tip = useRotatingTip(open);

  useEffect(() => {
    if (!open) return undefined;
    setActive(0);
    let i = 0;
    const t = setInterval(() => {
      i += 1;
      setActive(i);
      if (i >= steps.length) {
        clearInterval(t);
        setTimeout(() => onComplete && onComplete(), 550);
      }
    }, stepMs);
    return () => clearInterval(t);
    // eslint-disable-next-line
  }, [open]);

  const current = steps[Math.min(active, steps.length - 1)];
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.4, ease } }}
          className="fixed inset-0 z-[130] flex items-center justify-center clara-canvas-bg p-6"
          data-testid="progress-overlay" role="status" aria-live="polite">
          <motion.div className="flex flex-col items-center text-center max-w-md w-full"
            initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ scale: 1.04 }} transition={{ duration: 0.45, ease }}>
            <ClaraLoaderMark />
            <h2 className="mt-5 text-[30px] font-semibold tracking-[-0.02em] text-slate-900">{title}</h2>
            {subtitle && <p className="text-slate-500 mt-1">{subtitle}</p>}
            <div className="mt-6 h-6 flex items-center justify-center" data-testid="progress-step">
              <AnimatePresence mode="wait">
                <motion.p key={current} initial={{ opacity: 0, y: 6, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -6, filter: "blur(4px)" }} transition={{ duration: 0.3 }}
                  className="text-[15px] font-medium text-slate-700">{current}</motion.p>
              </AnimatePresence>
            </div>
            <span className="mt-4 h-[3px] w-48 rounded-full overflow-hidden bg-slate-900/[0.07]" aria-hidden="true">
              <motion.span className="block h-full rounded-full bg-[#7380b6]" initial={{ width: "0%" }}
                animate={{ width: `${Math.min(100, ((active + 1) / Math.max(1, steps.length)) * 100)}%` }} transition={{ duration: 0.6, ease }} />
            </span>
            {tip && (
              <div className="mt-10 min-h-[44px] flex items-center justify-center">
                <AnimatePresence mode="wait">
                  <motion.p key={tip} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.4 }}
                    className="text-[13px] text-slate-500 leading-relaxed max-w-sm" data-testid="progress-overlay-tip">
                    <span className="font-semibold text-[var(--clara-link)]">Tip · </span>{tip}
                  </motion.p>
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/**
 * Right after signing in, as in Clara: the chevron draws itself, the wordmark
 * slides out, "Welcome to Clara Campaigns", your name and a bar. Click to skip.
 */
export function WelcomeOverlay({ open, name, onDone: onDoneProp }) {
  const reduce = useReducedMotion();
  const [fired, setFired] = useState(false);
  const onDone = () => { if (fired) return; setFired(true); onDoneProp && onDoneProp(); };
  useEffect(() => {
    if (!open) { setFired(false); return undefined; }
    const t = setTimeout(onDone, reduce ? 900 : 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line
  }, [open]);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div key="welcome" className="fixed inset-0 z-[400] flex items-center justify-center clara-canvas-bg cursor-pointer"
          onClick={onDone} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.5, ease } }}
          data-testid="welcome-overlay">
          <motion.div className="flex flex-col items-center gap-6" exit={{ scale: 1.06, transition: { duration: 0.5, ease } }}>
            <div className="relative flex items-center gap-5">
              <motion.span aria-hidden="true" className="absolute left-[-29px] top-[-22px] h-24 w-24 rounded-full"
                style={{ background: "radial-gradient(circle, rgba(115,128,182,0.45), rgba(115,128,182,0) 70%)" }}
                initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: [0, 1, 0.55], scale: [0.6, 1.15, 1] }} transition={{ duration: 1.2, delay: 0.25, ease }} />
              <svg width="38" height="52" viewBox="0 0 350 481" fill="none" className="relative" aria-hidden="true">
                <motion.path d="M300 40L60 240.5L300 441" stroke="#7380b6" strokeWidth="58" strokeLinecap="round" strokeLinejoin="round"
                  initial={{ pathLength: reduce ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.75, ease }} />
              </svg>
              <motion.span className="h-12 w-px origin-center bg-slate-300" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }}
                transition={{ duration: 0.45, delay: reduce ? 0 : 0.55, ease }} />
              <span className="overflow-hidden">
                <motion.span className="block font-display text-[56px] font-bold leading-none tracking-tight text-slate-900"
                  initial={{ x: reduce ? 0 : "-105%", opacity: reduce ? 1 : 0 }} animate={{ x: 0, opacity: 1 }}
                  transition={{ duration: 0.6, delay: reduce ? 0 : 0.75, ease }}>
                  Clara
                </motion.span>
              </span>
            </div>
            <span className="flex flex-col items-center gap-2 mt-2">
              <span className="flex flex-wrap justify-center gap-x-[0.28em] text-[26px] sm:text-[30px] font-semibold tracking-[-0.02em] text-slate-900" data-testid="welcome-title">
                {["Welcome", "to", "Clara", "Campaigns"].map((w, i) => (
                  <motion.span key={w} initial={{ opacity: 0, y: 14, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                    transition={{ duration: 0.55, delay: reduce ? 0 : 1.2 + i * 0.14, ease }}
                    className={w === "Clara" || w === "Campaigns" ? "text-[#7380b6]" : ""}>{w}</motion.span>
                ))}
              </span>
              {name && (
                <motion.span className="text-[15px] font-medium text-slate-500" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: reduce ? 0 : 1.85, ease }}>
                  Good to see you, {name}
                </motion.span>
              )}
            </span>
            {!reduce && (
              <motion.span aria-hidden="true" className="mt-6 h-[3px] w-40 rounded-full overflow-hidden bg-slate-900/[0.06]"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9, duration: 0.4 }}>
                <motion.span className="block h-full rounded-full bg-[#7380b6]" initial={{ width: "0%" }} animate={{ width: "100%" }}
                  transition={{ delay: 0.9, duration: 2, ease: "easeInOut" }} />
              </motion.span>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
