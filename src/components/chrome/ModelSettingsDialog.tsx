import { modeNames, type ServiceMode } from "@core/platform.ts";
import { ServicePreferences } from "./ServicePreferences.tsx";
import { Cpu, Laptop, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useCanvasStore } from "@/store/canvasStore.ts";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  SegmentedControl,
  type SegmentedOption,
} from "@/components/ui/index.ts";

type VisibleMode = Extract<ServiceMode, "smart" | "local">;

const MODE_OPTIONS: SegmentedOption<VisibleMode>[] = [
  { value: "smart", label: modeNames.smart, icon: <Sparkles className="h-3.5 w-3.5" /> },
  { value: "local", label: modeNames.local, icon: <Laptop className="h-3.5 w-3.5" /> },
];

export function ModelSettingsDialog() {
  const settingsOpen = useCanvasStore((s) => s.settingsOpen);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const setService = useCanvasStore((s) => s.setService);
  const serviceMode = useCanvasStore((s) => s.serviceMode);
  const preference = useCanvasStore((s) => s.quality);
  const [mode, setMode] = useState<VisibleMode>(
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
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <DialogContent size="md">
        <DialogHeader>
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <Cpu className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <DialogTitle>生成设置</DialogTitle>
            <DialogDescription>
              {mode === "local"
                ? "本机处理不消耗试用点数。"
                : "按任务和档位自动匹配最合适的模型，无需手动配置密钥。"}
            </DialogDescription>
          </div>
        </DialogHeader>

        <SegmentedControl
          ariaLabel="服务模式"
          className="mb-4 shrink-0"
          value={mode}
          onValueChange={setMode}
          options={MODE_OPTIONS}
        />

        <div className="min-h-0 overflow-y-auto overscroll-contain pr-1">
          <ServicePreferences mode={mode} quality={quality} onChange={setQuality} />
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary" size="md">
              取消
            </Button>
          </DialogClose>
          <Button variant="primary" size="md" onClick={handleSave}>
            保存设置
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
