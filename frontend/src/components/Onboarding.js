import { motion } from "framer-motion";
import { useAuth } from "@/context/AuthContext";
import { BrandingForm } from "@/pages/Branding";
import { Sparkles } from "lucide-react";

export default function Onboarding() {
  const { refreshUser } = useAuth();

  const finish = async () => {
    await refreshUser();
  };

  return (
    <div className="fixed inset-0 z-[2000] bg-black/30 backdrop-blur-[2px] flex items-start justify-center p-4 overflow-y-auto">
      <motion.div initial={{ opacity: 0, y: 20, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 220, damping: 24 }}
        data-testid="onboarding-modal"
        className="w-full max-w-xl rounded-[28px] bg-white clara-soft shadow-2xl my-[6vh] overflow-hidden">
        <div className="clara-aurora px-7 py-7">
          <div className="flex items-center gap-2 text-[#5f6ca3] text-[12px] font-semibold mb-2">
            <Sparkles className="h-4 w-4" /> Welcome to Clara
          </div>
          <h1 className="text-[26px] font-semibold tracking-[-0.02em] text-slate-900">Set up your company</h1>
          <p className="text-sm text-slate-600 mt-1">Add your logo, brand colors and website. We'll apply them automatically to every newsletter you send.</p>
        </div>
        <div className="px-7 py-6">
          <BrandingForm compact onSaved={finish} />
        </div>
      </motion.div>
    </div>
  );
}
