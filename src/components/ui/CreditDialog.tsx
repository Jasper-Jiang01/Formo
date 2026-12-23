import { useEffect, useState } from "react";
import { ArrowRight, ChevronDown, Coins, Sparkles, X } from "lucide-react";
import {
  creditShortfall,
  onCreditShortfall,
  type CreditShortfall,
  formatCreditBalance,
  formatCredits,
  type CreditBreakdownItem,
} from "@core/platform.ts";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "./dialog.tsx";

export interface CreditQuote {
  onRecharge: () => void;
  cost?: number;
  available?: number;
  preview?: string;
  photos?: { image: string; scope: string }[];
  imageNotice?: string;
  model?: string;
  breakdown?: CreditBreakdownItem[];
  detail?: string;
}

interface CreditDialogProps extends CreditQuote {
  title: string;
  description: string;
  confirmLabel?: string;
  disabled?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

const button =
  "h-10 rounded-[11px] text-[13px] font-medium transition duration-150 active:scale-[.98] disabled:pointer-events-none disabled:opacity-40";

export function CreditDialog({
  title,
  description,
  cost,
  available,
  preview,
  photos = [],
  imageNotice,
  model,
  breakdown = [],
  detail,
  confirmLabel = "确认生成",
  disabled,
  error,
  onCancel,
  onConfirm,
  onRecharge,
}: CreditDialogProps) {
  const missing = error ? 0 : creditShortfall(cost, available);
  const Icon = missing ? Coins : Sparkles;
  function recharge() {
    onCancel();
    onRecharge();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent
        size="sm"
        showClose={false}
        overlayClassName="z-[200] bg-canvas/55 backdrop-blur-[2px]"
        className="nodrag nopan nowheel z-[201] w-[min(92vw,360px)] gap-4 overflow-y-auto overscroll-contain rounded-[20px] p-[18px]"
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          {preview ? (
            <img
              src={preview}
              alt="待发送图片"
              referrerPolicy="no-referrer"
              className="size-11 shrink-0 rounded-xl bg-well object-contain ring-1 ring-line"
            />
          ) : (
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-fill-hover text-ink">
              <Icon size={21} strokeWidth={1.6} aria-hidden />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-[15px] leading-5 font-semibold">
              {missing ? "积分不足" : title}
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs leading-[18px] [overflow-wrap:anywhere]">
              {missing ? `${title} · 还差 ${formatCredits(missing)}` : error || description}
            </DialogDescription>
          </div>
          <DialogClose
            aria-label="关闭"
            className="-mt-1 -mr-1 grid size-7 shrink-0 place-items-center self-start rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
          >
            <X size={16} aria-hidden />
          </DialogClose>
        </div>

        {!missing && photos.length > 0 && (
          <p className="text-xs leading-5 text-muted">确认后，以下图片和相关指令将发送给模型服务商。请确认你有权使用这些素材。</p>
        )}
        {photos.length > 0 && (
          <div
            aria-label="发送给模型的图片"
            role="list"
            className={`grid gap-2 ${photos.length > 2 ? "grid-cols-3" : photos.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}
          >
            {photos.map(({ image, scope }, index) => {
              const board = scope.startsWith("情绪板");
              const label = board ? "参考" : scope.startsWith("只作参考") ? "风格参考" : scope;
              const caption = scope === "主图" ? "保留主体" : board ? "参考风格" : "";
              return (
                <figure role="listitem" key={index} className="min-w-0" title={board ? scope.replace("情绪板", "参考") : scope}>
                  <img
                    src={image}
                    alt={`图 ${index + 1} · ${label}`}
                    referrerPolicy="no-referrer"
                    className={`w-full rounded-xl border border-line bg-well object-contain ${photos.length > 2 ? "h-20" : "h-28"}`}
                  />
                  <figcaption className="mt-1.5 truncate text-center text-[11px] leading-4 text-ink-2">
                    {photos.length > 1 && `图 ${index + 1} · `}{label}
                    {caption && <span className="text-muted"> · {caption}</span>}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        )}
        {imageNotice && (
          <p
            role="note"
            className="rounded-xl bg-well px-3 py-2.5 text-xs leading-[18px] text-ink-2"
          >
            {imageNotice}
          </p>
        )}

        {!error && (
          <details open className="group border-t border-line pt-3.5 text-xs text-ink-2 tabular-nums">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-1 rounded-sm [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-1.5">
                {breakdown.some((item) => item.unitLabel === "步") ? "最多消耗" : "预计消耗"}{" "}
                <strong className="text-sm font-semibold text-ink">
                  {cost === undefined ? "按模型计费" : formatCredits(cost)}
                </strong>
                <ChevronDown
                  size={14}
                  aria-hidden
                  className="text-muted transition group-open:rotate-180 group-hover:text-ink"
                />
              </span>
              {available !== undefined && (
                <span className="text-muted">当前可用 {formatCreditBalance(available)}</span>
              )}
            </summary>
            <div className="mt-3 space-y-2 rounded-xl bg-well px-3 py-2.5 text-[11.5px] leading-[18px] [overflow-wrap:anywhere]">
              {breakdown.length
                ? breakdown.map((item) => (
                    <div key={item.task}>
                      <div className="flex justify-between gap-3">
                        <span>
                          {item.label} · {item.quantity} {item.unitLabel}
                        </span>
                        <span className="shrink-0">{formatCredits(item.maxCost)}</span>
                      </div>
                      <p className="text-muted">
                        {item.provider} / {item.model}
                        {item.backup && " · 备用 " + item.backup}
                      </p>
                    </div>
                  ))
                : model && <p>{model}</p>}
              {detail && <p>{detail}</p>}
              {cost !== undefined && (
                <p className="text-muted">按服务端成功返回的有效结果计费。失败、取消或原样返回的图片不计费，已结算结果可在用量记录中核对。</p>
              )}
            </div>
          </details>
        )}

        <div className="grid grid-cols-[2fr_3fr] gap-2">
          <DialogClose
            className={button + " bg-floating-control text-ink hover:bg-floating-control-hover"}
          >
            取消
          </DialogClose>
          <button
            type="button"
            key={missing ? "recharge" : "confirm"}
            disabled={!missing && disabled}
            onClick={missing ? recharge : onConfirm}
            className={button + " bg-primary text-primary-foreground hover:opacity-90"}
          >
            {missing ? (
              <span className="inline-flex items-center gap-1.5">
                去充值 <ArrowRight size={15} aria-hidden />
              </span>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Balance failures outside a pending quote, including a rejected server reservation. */
export function CreditShortfallHost({ onRecharge }: { onRecharge: () => void }) {
  const [notice, setNotice] = useState<CreditShortfall>();
  useEffect(() => onCreditShortfall(setNotice), []);
  if (!notice) return null;
  const close = () => setNotice(undefined);
  return (
    <CreditDialog
      {...notice}
      description=""
      onCancel={close}
      onConfirm={close}
      onRecharge={onRecharge}
    />
  );
}
