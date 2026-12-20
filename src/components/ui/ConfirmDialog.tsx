import { CreditDialog, type CreditQuote } from "./CreditDialog.tsx";
import { creditShortfall, formatCreditBalance, formatCredits } from "@core/platform.ts";
import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "./button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./dialog.tsx";

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  credits?: CreditQuote;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (accepted: boolean) => void;
}

type Listener = (pending: PendingConfirm | null) => void;

const listeners = new Set<Listener>();
let activeRequest: PendingConfirm | null = null;

function notifyListeners() {
  for (const listener of listeners) listener(activeRequest);
}

/**
 * Unified async confirmation dialog backed by Radix Dialog.
 * Use native confirmation if the host is absent. Paid actions require an explicit response.
 */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (listeners.size === 0) {
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      let msg = options.description ? `${options.title}\n${options.description}` : options.title;
      if (options.credits?.cost !== undefined) {
        msg += "\n预计消耗 " + formatCredits(options.credits.cost) +
          "，当前可用 " + formatCreditBalance(options.credits.available);
      }
      if (options.credits && creditShortfall(options.credits.cost, options.credits.available)) {
        if (window.confirm(msg + "\n积分不足，查看积分？")) options.credits.onRecharge();
        return Promise.resolve(false);
      }
      return Promise.resolve(window.confirm(msg));
    }
    return Promise.resolve(!options.credits);
  }
  if (activeRequest) {
    activeRequest.resolve(false);
    activeRequest = null;
  }
  return new Promise<boolean>((resolve) => {
    activeRequest = { ...options, resolve };
    notifyListeners();
  });
}

function settle(accepted: boolean) {
  const current = activeRequest;
  activeRequest = null;
  notifyListeners();
  current?.resolve(accepted);
}

export function ConfirmDialogHost() {
  const [pending, setPending] = useState<PendingConfirm | null>(activeRequest);

  useEffect(() => {
    listeners.add(setPending);
    setPending(activeRequest);
    return () => {
      listeners.delete(setPending);
    };
  }, []);

  if (pending?.credits) {
    return (
      <CreditDialog
        {...pending.credits}
        title={pending.title}
        description={pending.description ?? ""}
        confirmLabel={pending.confirmLabel}
        onCancel={() => settle(false)}
        onConfirm={() => settle(true)}
      />
    );
  }

  return (
    <Dialog open={Boolean(pending)} onOpenChange={(open) => !open && settle(false)}>
      <DialogContent
        size="sm"
        showClose={false}
        overlayClassName="z-[120] bg-black/65 backdrop-blur-xs"
        className="z-[121]"
      >
        {pending && (
          <>
            <div className="flex items-start gap-3">
              {pending.destructive && (
                <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-rose-500/25 bg-rose-500/12 text-rose-400">
                  <AlertTriangle className="h-4 w-4" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-sm">{pending.title}</DialogTitle>
                {pending.description && (
                  <DialogDescription className="mt-1.5 max-h-[50vh] overflow-y-auto whitespace-pre-line break-words text-ink-2">
                    {pending.description}
                  </DialogDescription>
                )}
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => settle(false)}>
                {pending.cancelLabel || "取消"}
              </Button>
              <Button
                variant={pending.destructive ? "destructive" : "primary"}
                size="sm"
                onClick={() => settle(true)}
              >
                {pending.confirmLabel || "确认"}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
