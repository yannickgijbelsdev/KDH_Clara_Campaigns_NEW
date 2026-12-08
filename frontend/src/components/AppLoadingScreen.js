import { useEffect, useState } from "react";

/* Shown while the app checks the session. After a while it offers a retry, as in Clara. */
export default function AppLoadingScreen() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 10000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="min-h-screen flex items-center justify-center clara-canvas-bg px-6" data-testid="app-loading-screen">
      <div className="flex flex-col items-center text-center">
        <span className="clara-orbit clara-orbit-sm" aria-hidden="true"><span /><span /><span /></span>
        {slow && (
          <div className="mt-4 max-w-sm" data-testid="app-loading-help">
            <p className="text-sm font-medium text-[var(--clara-text)]">Clara Campaigns is taking longer than usual</p>
            <p className="mt-1 text-xs text-[var(--clara-muted)]">Hang on, or try again.</p>
            <button onClick={() => window.location.reload()}
              className="mt-4 rounded-full bg-[#7380b6] px-5 py-2 text-sm font-medium text-white hover:bg-[#5f6ba3]">
              Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
