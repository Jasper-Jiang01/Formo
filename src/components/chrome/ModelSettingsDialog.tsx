import { modeNames, type ServiceMode } from "@core/platform.ts";
import { ServicePreferences } from "./ServicePreferences.tsx";
import * as Dialog from "@radix-ui/react-dialog";
import { Cpu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useCanvasStore } from "@/store/canvasStore.ts";

const VISIBLE_MODES: Extract<ServiceMode, "smart" | "local">[] = ["smart", "local"];

export function ModelSettingsDialog() {
  const settingsOpen = useCanvasStore((s) => s.settingsOpen);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const setService = useCanvasStore((s) => s.setService);
  const serviceMode = useCanvasStore((s) => s.serviceMode);
  const preference = useCanvasStore((s) => s.quality);
  const [mode, setMode] = useState<"smart" | "local">(
    serviceMode === "local" ? "local" : "smart",
  );
  const [quality, setQuality] = useState(preference);

  useEffect(() => {
    if (settingsOpen) {
      setMode(serviceMode === "local" ? "local" : "smart");
      setQuality(preference);
    }
  }, [settingsOpen, serviceMode, preference]);

  const handleSave = () => {
    setService(mode, quality);
    setSettingsOpen(false);
  };

  return (
    <Dialog.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm" />
        <Dialog.Content className="altera-glass fixed top-1/2 left-1/2 z-50 flex max-h-[88vh] w-[min(560px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[22px] border border-line p-5 text-ink shadow-[0_24px_64px_rgba(0,0,0,0.65)] focus:outline-none">
          {/* Header */}
          <div className="mb-4 flex shrink-0 items-center justify-between border-b border-line pb-3">
            <div className="flex items-center gap-2.5">
              <span className="grid h-7 w-7 place-items-center rounded-xl bg-fill-selected text-ink">
                <Cpu className="h-4 w-4" />
              </span>
              <div>
                <Dialog.Title className="text-base font-semibold text-ink">生成设置</Dialog.Title>
                <Dialog.Description className="text-[11.5px] text-muted">
                  {mode === "local"
                    ? "本机处理不消耗试用点数。"
                    : "按任务和档位自动匹配最合适的模型，无需手动配置密钥。"}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                aria-label="关闭"
                className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="mb-4 grid shrink-0 grid-cols-2 gap-1 rounded-xl border border-line bg-well p-1">
            {VISIBLE_MODES.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                className="rounded-lg px-2 py-2 text-xs font-medium text-muted transition hover:text-ink aria-pressed:bg-surface-2 aria-pressed:text-ink aria-pressed:shadow-sm"
                onClick={() => setMode(m)}
              >
                {modeNames[m]}
              </button>
            ))}
          </div>

          <div className="min-h-0 overflow-y-auto overscroll-contain pr-1">
            <ServicePreferences mode={mode} quality={quality} onChange={setQuality} />
          </div>

          {/* Footer */}
          <div className="mt-4 flex shrink-0 items-center justify-end gap-2 border-t border-line pt-3">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-xl border border-line-strong bg-surface-2 px-4 py-2 text-xs font-semibold text-ink-2 transition hover:text-ink"
              >
                取消
              </button>
            </Dialog.Close>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
            >
              保存设置
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
