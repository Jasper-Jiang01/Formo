import { useCanvasStore } from "@/store/canvasStore.ts";
import { CreditCenterDialog } from "./CreditCenterDialog.tsx";

export function ModelSettingsDialog({ onOpenAuth }: { onOpenAuth: () => void }) {
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const quality = useCanvasStore((s) => s.quality);
  const service = useCanvasStore((s) => s.service);
  const error = useCanvasStore((s) => s.serviceError);
  const refresh = useCanvasStore((s) => s.refreshPlatform);

  return (
    <CreditCenterDialog
      quality={quality}
      service={service}
      error={error}
      refresh={refresh}
      onLogin={() => {
        setSettingsOpen(false);
        onOpenAuth();
      }}
      onClose={() => setSettingsOpen(false)}
    />
  );
}
