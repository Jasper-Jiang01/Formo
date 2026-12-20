import { useCanvasStore } from "@/store/canvasStore.ts";
import { CreditCenterDialog } from "./CreditCenterDialog.tsx";

export function ModelSettingsDialog() {
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const quality = useCanvasStore((s) => s.quality);
  const service = useCanvasStore((s) => s.service);
  const error = useCanvasStore((s) => s.serviceError);
  const refresh = useCanvasStore((s) => s.refreshPlatform);
  const showToast = useCanvasStore((s) => s.showToast);

  return (
    <CreditCenterDialog
      quality={quality}
      onSave={(next) => {
        const state = useCanvasStore.getState();
        state.setService(state.serviceMode, next);
      }}
      service={service}
      error={error}
      refresh={refresh}
      showToast={showToast}
      onClose={() => setSettingsOpen(false)}
    />
  );
}
