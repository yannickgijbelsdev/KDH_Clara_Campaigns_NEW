import { Toaster as Sonner } from "sonner";
import { CheckCircle2, AlertCircle, AlertTriangle, Info, Loader2 } from "lucide-react";
import { useTheme } from "@/lib/theme";

const icon = (Cmp, tone, spin) => (
  <span className={`clara-toast-icon clara-toast-icon--${tone}`}>
    <Cmp className={`h-[18px] w-[18px] ${spin ? "animate-spin" : ""}`} strokeWidth={1.8} />
  </span>
);

/* Notifications, styled exactly like Clara's (top centre, icon tile, light and dark). */
export default function ClaraToaster(props) {
  const [theme] = useTheme();
  return (
    <Sonner
      theme={theme}
      position="top-center"
      offset={20}
      gap={10}
      visibleToasts={4}
      closeButton
      icons={{
        success: icon(CheckCircle2, "success"),
        error: icon(AlertCircle, "error"),
        warning: icon(AlertTriangle, "warning"),
        info: icon(Info, "info"),
        loading: icon(Loader2, "info", true),
      }}
      toastOptions={{
        duration: 3500,
        unstyled: true,
        classNames: {
          toast: "clara-toast",
          title: "clara-toast-title",
          description: "clara-toast-desc",
          content: "clara-toast-content",
          icon: "clara-toast-iconslot",
          actionButton: "clara-toast-action",
          cancelButton: "clara-toast-cancel",
          closeButton: "clara-toast-close",
        },
      }}
      {...props}
      richColors={false}
    />
  );
}
