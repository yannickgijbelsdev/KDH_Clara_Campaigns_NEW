import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useRotatingTip } from "@/lib/tips";
import { ClaraLoaderMark } from "@/components/ProgressOverlay";

// Full-screen overlay while something takes a while (an import): Clara's loader,
// what's happening, and rotating tips — the same look as the other overlays.
export function BearLoader({ open = true, label = "Loading…" }) {
  const tip = useRotatingTip(open);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          data-testid="bear-loader" role="status" aria-live="polite"
          className="fixed inset-0 z-[140] flex items-center justify-center clara-canvas-bg p-6">
          <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.45 }}
            className="flex flex-col items-center text-center max-w-md w-full">
            <ClaraLoaderMark />
            <p className="mt-5 text-[26px] font-semibold tracking-[-0.02em] text-slate-900">{label}</p>
            <div className="mt-10 min-h-[44px] flex items-center justify-center">
              <AnimatePresence mode="wait">
                <motion.p key={tip} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.4 }} className="text-[13px] text-slate-500 leading-relaxed max-w-sm" data-testid="bear-loader-tip">
                  <span className="font-semibold text-[var(--clara-link)]">Tip · </span>{tip}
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
