import { Coins } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/index.ts";
import { ServicePreferences, type CreditCenterProps } from "./ServicePreferences.tsx";

export function CreditCenterDialog({
  onClose,
  ...props
}: CreditCenterProps & { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="lg"
        overlayClassName="z-[210] bg-canvas/75"
        className="z-[211] max-h-[calc(100dvh-24px)] w-[min(94vw,560px)] bg-surface! p-0 max-sm:rounded-[18px] sm:[&>button]:top-[18px] sm:[&>button]:right-[22px]"
      >
        <DialogHeader className="mb-0 h-[64px] items-center px-4 pb-0 sm:h-[70px] sm:px-6">
          <Coins size={19} />
          <DialogTitle>我的积分</DialogTitle>
          <DialogDescription className="sr-only">
            查看当前积分余额、已消耗积分与充值入口。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-auto overflow-y-auto overscroll-contain p-4 pt-3 sm:px-6 sm:pt-3 sm:pb-6">
          <ServicePreferences {...props} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
