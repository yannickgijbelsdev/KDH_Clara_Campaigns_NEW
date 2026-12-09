import { createContext, useCallback, useContext, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle } from "lucide-react";

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const resolver = useRef(null);

  const confirm = (opts = {}) =>
    new Promise((resolve) => {
      resolver.current = resolve;
      setState({
        title: opts.title || "Are you sure?",
        message: opts.message || "",
        confirmText: opts.confirmText || "Confirm",
        cancelText: opts.cancelText || "Cancel",
        danger: opts.danger !== false,
      });
    });

  const close = (result) => {
    if (resolver.current) resolver.current(result);
    resolver.current = null;
    setState(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {createPortal(
        <AnimatePresence>
          {state && (
            <>
              <motion.div key="confirm-overlay" className="fixed inset-0 z-[2000] bg-black/30 backdrop-blur-[2px]"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => close(false)} />
              <motion.div key="confirm-panel" role="alertdialog" aria-modal="true" data-testid="confirm-dialog"
                className="fixed left-1/2 top-1/2 z-[2001] w-[calc(100vw-32px)] max-w-[420px] bg-white rounded-[28px] clara-soft p-6 focus:outline-none"
                initial={{ opacity: 0, scale: 0.96, x: "-50%", y: "-46%" }}
                animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
                exit={{ opacity: 0, scale: 0.97, x: "-50%", y: "-48%" }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                onKeyDown={(e) => e.key === "Escape" && close(false)}>
                <div className={`w-11 h-11 rounded-2xl flex items-center justify-center mb-4 ${state.danger ? "bg-red-50 text-red-600" : "bg-[#7380b6]/10 text-[#7380b6]"}`}>
                  <AlertTriangle className="h-[22px] w-[22px]" />
                </div>
                <h3 className="text-base font-semibold text-slate-900 whitespace-pre-line">{state.title}</h3>
                {state.message && <p className="text-sm text-slate-500 mt-1.5 whitespace-pre-line">{state.message}</p>}
                <div className="flex justify-end gap-2 mt-6">
                  <button data-testid="confirm-cancel" onClick={() => close(false)}
                    className="h-10 px-4 rounded-full text-sm text-slate-600 hover:bg-slate-100">{state.cancelText}</button>
                  <button data-testid="confirm-accept" onClick={() => close(true)} autoFocus
                    className={`h-10 px-5 rounded-full text-sm font-medium text-white ${state.danger ? "bg-red-600 hover:bg-red-700" : "bg-[#7380b6] hover:bg-[#5f6ca3]"}`}>{state.confirmText}</button>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </ConfirmContext.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmContext);
