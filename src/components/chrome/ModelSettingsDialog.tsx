import { modeNames, needsCloudAuth, type ServiceMode } from "@core/platform.ts";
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
  const service = useCanvasStore((s) => s.service);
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

  const hasCloudRoutes = Object.keys(service?.catalog[quality] ?? {}).length > 0;
  const authBlocked = mode === "smart" && needsCloudAuth(service);
  const statusPill =
    mode === "local"
      ? { dot: "bg-ink-2/60", text: "本机离线", tone: "text-ink-2 border-line bg-well/80" }
      : authBlocked
        ? { dot: "bg-amber-400", text: "待登录", tone: "text-amber-200 border-amber-500/30 bg-amber-500/10" }
        : hasCloudRoutes
          ? { dot: "bg-jade shadow-[0_0_8px_rgba(31,216,164,0.55)]", text: "云端已就绪", tone: "text-jade border-jade/25 bg-jade/[0.08]" }
          : { dot: "bg-muted", text: "连接中", tone: "text-muted border-line bg-well/80" };

  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <DialogContent size="md" className="overflow-hidden">
        <DialogHeader className="pb-3.5">
          <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/[0.1] bg-gradient-to-b from-white/[0.08] to-white/[0.02] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
            <Cpu className="h-[17px] w-[17px]" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <DialogTitle className="tracking-tight">生成设置</DialogTitle>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${statusPill.tone}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusPill.dot}`} />
                {statusPill.text}
              </span>
            </div>
            <DialogDescription className="mt-0.5 text-[12px]">
              {mode === "local"
                ? "所有计算均在本机浏览器完成，不上传图片、不消耗云端积分。"
                : "按任务与档位自动调度最优模型，无需手动管理密钥。"}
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

        <div className="min-h-0 overflow-y-auto overscroll-contain pr-0.5">
          <ServicePreferences mode={mode} quality={quality} onChange={setQuality} />
        </div>

        <DialogFooter className="mt-4 pt-3.5">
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
