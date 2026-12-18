import { Check, Coins } from "lucide-react";
import { useState } from "react";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/index.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { ServicePreferences } from "./ServicePreferences.tsx";

export function ModelSettingsDialog() {
  const settingsOpen = useCanvasStore((s) => s.settingsOpen);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const setService = useCanvasStore((s) => s.setService);
  const preference = useCanvasStore((s) => s.quality);
  const allowed = useCanvasStore((s) => s.service?.tier?.allowedQualities);
  const [draft, setDraft] = useState(preference);
  const quality = allowed && !allowed.includes(draft) ? (allowed[0] ?? draft) : draft;

  const handleSave = () => {
    setService("smart", quality);
    setSettingsOpen(false);
  };

  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <DialogContent
        size="lg"
        overlayClassName="bg-canvas/75"
        className="sm:min-h-[min(620px,calc(100dvh-24px))] max-h-[calc(100dvh-24px)] w-[min(94vw,760px)] bg-surface! p-0 max-sm:rounded-[18px] sm:[&>button]:top-[19px] sm:[&>button]:right-[25px]"
      >
        <DialogHeader className="mb-0 h-[68px] items-center px-4 pb-0 sm:h-[78px] sm:px-[25px]">
          <Coins size={20} />
          <DialogTitle>积分与生成设置</DialogTitle>
          <DialogDescription className="sr-only">
            查看积分余额、充值积分并选择生成画质档位，平台自动匹配最优生成效果。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-auto overflow-y-auto overscroll-contain p-4 sm:px-[27px] sm:pt-4">
          <ServicePreferences mode="smart" quality={quality} onChange={setDraft} />
        </div>

        <DialogFooter className="mt-0 flex-wrap gap-2 border-0 px-4 max-[370px]:px-3 max-[370px]:gap-1 max-[370px]:[&>button]:px-2 max-[370px]:[&>button]:text-xs max-[370px]:[&>button>svg]:hidden pt-2 pb-4 sm:gap-3 sm:px-[27px] sm:pt-4 sm:pb-[31px] [&>button]:h-[46px] [&>button]:rounded-[10px] [&>button]:text-sm [&>button]:font-medium">
          <DialogClose asChild>
            <Button className="sm:w-[98px]">取消</Button>
          </DialogClose>
          <Button variant="primary" className="max-sm:flex-1 sm:w-[174px]" onClick={handleSave}>
            <Check size={15} />
            保存设置
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
