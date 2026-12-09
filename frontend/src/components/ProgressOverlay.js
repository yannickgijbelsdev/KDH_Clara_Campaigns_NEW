import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useRotatingTip } from "@/lib/tips";

export function ProgressOverlay({ open, title, subtitle, steps, onComplete, stepMs = 850 }) {
  const [active, setActive] = useState(0);
  const tip = useRotatingTip(open);

  useEffect(() => {
    if (!open) return;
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

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/30 backdrop-blur-[2px] p-4">
          <motion.div initial={{ opacity: 0, scale: 0.94, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }} transition={{ type: "spring", stiffness: 260, damping: 24 }}
            data-testid="progress-overlay"
            className="bg-white rounded-[28px] clara-soft w-full max-w-lg px-10 py-9">
            <span className="clara-orbit mx-auto block mb-4" aria-hidden="true"><span /><span /><span /></span>
            <h2 className="text-[28px] font-semibold tracking-[-0.02em] text-slate-900 text-center">{title}</h2>
            <p className="text-slate-500 text-center mt-1 mb-6">{subtitle}</p>
            {/* The step we're on, one line at a time (no checklist) */}
            <div className="h-7 flex items-center justify-center" data-testid="progress-step">
              <AnimatePresence mode="wait">
                <motion.p key={Math.min(active, steps.length - 1)} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.25 }} className="text-[15px] font-medium text-slate-700 text-center">
                  {steps[Math.min(active, steps.length - 1)]}
                </motion.p>
              </AnimatePresence>
            </div>
            <div className="mt-4 mx-auto max-w-[220px] h-1 rounded-full bg-slate-200 overflow-hidden" aria-hidden="true">
              <motion.div className="h-full bg-[#7380b6] rounded-full" initial={{ width: "0%" }}
                animate={{ width: `${Math.min(100, (active / Math.max(1, steps.length)) * 100)}%` }} transition={{ duration: 0.4 }} />
            </div>
            <div className="mt-7 rounded-2xl bg-[var(--clara-well)] px-5 py-4 min-h-[68px] flex items-center justify-center">
              <AnimatePresence mode="wait">
                <motion.p
                  key={tip}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.4 }}
                  className="text-sm text-slate-600 leading-relaxed text-center"
                  data-testid="progress-overlay-tip"
                >
                  <span className="font-semibold text-[var(--clara-link)]">Tip · </span>
                  {tip}
                </motion.p>
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
