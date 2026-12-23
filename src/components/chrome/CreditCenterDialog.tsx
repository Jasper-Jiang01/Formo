import { useEffect, useState } from "react";
import { Coins, RefreshCw } from "lucide-react";
import { needsCloudAuth, type Capabilities, type Quality } from "@core/platform.ts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/index.ts";
import { CreditOverview, CreditSections } from "./ServicePreferences.tsx";

interface CreditCenterProps {
  quality: Quality;
  service?: Capabilities;
  error?: string;
  refresh: () => Promise<void>;
  onClose: () => void;
  onLogin?: () => void;
}

export function CreditCenterDialog({
  service,
  quality,
  error,
  refresh,
  onClose,
  onLogin,
}: CreditCenterProps) {
  const [refreshing, setRefreshing] = useState(false);
  const login = needsCloudAuth(service);
  const usage = !login && service ? service.usage : undefined;

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        overlayClassName="z-[210] bg-canvas/75"
        className="z-[211] max-h-[calc(100dvh-24px)] w-[min(94vw,552px)] rounded-[24px] bg-surface! p-0 max-sm:rounded-[18px] [&>button]:top-2 sm:[&>button]:top-3.5 sm:[&>button]:right-5"
      >
        <DialogHeader className="mb-0 h-[52px] sm:h-16 items-center gap-2.5 border-0 pl-4 pr-16 pb-0 sm:pl-6">
          <Coins size={19} aria-hidden />
          <DialogTitle className="text-[17px] font-semibold">我的积分</DialogTitle>
          {!login && service?.tier?.label && (
            <span className="truncate rounded-full bg-fill-hover px-2.5 py-1 text-[11px] text-ink-2">
              {service.tier.label}
            </span>
          )}
          <Button
            className="ml-auto"
            size="icon-sm"
            variant="ghost"
            aria-label="刷新积分"
            title="刷新积分"
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true);
              try {
                await refresh();
              } finally {
                setRefreshing(false);
              }
            }}
          >
            <RefreshCw size={15} className={refreshing ? "motion-safe:animate-spin" : undefined} />
          </Button>
          <DialogDescription className="sr-only">
            查看积分余额、充值积分、查询使用记录和计费规则。
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-3 sm:px-6 sm:pb-6">
          <CreditOverview
            usage={usage}
            login={login}
            onLogin={onLogin}
            error={error}
            loading={!service && !error}
          />
          <CreditSections
            usage={usage}
            service={service}
            quality={quality}
            login={login}
            onLogin={onLogin}
            onRefresh={refresh}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
