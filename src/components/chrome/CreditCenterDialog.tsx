import { useState } from "react";
import type { Quality } from "@core/platform.ts";
import { Coins } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/index.ts";
import { TIER_META, ServicePreferences, type CreditCenterProps } from "./ServicePreferences.tsx";

export function CreditCenterDialog({
  onClose,
  onSave,
  ...props
}: CreditCenterProps & { onClose: () => void; onSave?: (quality: Quality) => void }) {
  const [draft, setDraft] = useState(props.quality);
  const allowed = props.service?.tier?.allowedQualities;
  const selected = allowed?.length && !allowed.includes(draft) ? allowed[0] ?? draft : draft;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="lg"
        overlayClassName="z-[210] bg-canvas/75"
        className="z-[211] max-h-[calc(100dvh-24px)] w-[min(94vw,560px)] bg-surface! p-0 max-sm:rounded-[18px] sm:[&>button]:top-[18px] sm:[&>button]:right-[22px]"
      >
        <DialogHeader className="mb-0 h-[64px] items-center px-4 pb-0 sm:h-[70px] sm:px-6">
          <Coins size={19} />
          <DialogTitle>{onSave ? "积分与生成设置" : "我的积分"}</DialogTitle>
          <DialogDescription className="sr-only">
            {onSave ? "查看用量并设置下一次生成的画质。" : "查看积分余额与消耗记录。"}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-auto overflow-y-auto overscroll-contain p-4 pt-3 sm:px-6 sm:pt-3 sm:pb-6">
          {onSave && <fieldset className="mb-4">
            <legend className="mb-2 text-sm font-medium">生成画质</legend>
            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(TIER_META) as Quality[]).map((id) => (
                <button key={id} type="button" aria-pressed={selected === id}
                  disabled={allowed && !allowed.includes(id)} onClick={() => setDraft(id)}
                  className="rounded-xl border border-line py-3 text-xs transition aria-pressed:border-ink aria-pressed:bg-fill-hover disabled:opacity-40 sm:text-sm">
                  {TIER_META[id].name}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">{TIER_META[selected].hint} · 生成前确认实际消耗</p>
          </fieldset>}
          <ServicePreferences {...props} quality={selected} />
        </div>
        {onSave && <div className="flex shrink-0 justify-end gap-3 border-t border-line px-4 py-3 text-sm">
          <button type="button" className="px-3" onClick={onClose}>取消</button>
          <button type="button" className="rounded-xl bg-primary px-4 py-2 text-primary-foreground"
            onClick={() => { if (selected !== props.quality) onSave(selected); onClose(); }}>保存设置</button>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
