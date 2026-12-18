import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

const CHUNK_RELOAD_KEY = "altera_chunk_reload_at";

function isStaleChunkError(error: Error): boolean {
  const msg = error?.message || "";
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk/i.test(
    msg,
  );
}

function tryReloadOnceForStaleChunk(): boolean {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || "0");
    if (Date.now() - last > 15_000) {
      sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
      window.location.reload();
      return true;
    }
  } catch {
    window.location.reload();
    return true;
  }
  return false;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || "渲染画布时发生未知异常",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (isStaleChunkError(error) && tryReloadOnceForStaleChunk()) {
      return;
    }
    console.error("[Altera ErrorBoundary]", error, info.componentStack);
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: "" });
  };

  handleResetAll = async () => {
    const { confirmAction } = await import("./ConfirmDialog.tsx");
    const ok = await confirmAction({
      title: "重置所有本地数据？",
      description: "将永久删除当前浏览器中的画布和收藏，确定继续？",
      confirmLabel: "确认清除",
      destructive: true,
    });
    if (!ok) return;
    try {
      const { clearWorkspaceInIndexedDb } = await import("@core/persistence.ts");
      await clearWorkspaceInIndexedDb();
    } catch {
      this.setState({ message: "无法清除本机存储，请检查浏览器权限" });
      return;
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-canvas p-6 text-ink">
        <div className="altera-glass w-full max-w-md rounded-2xl border border-line-strong p-6 text-center shadow-2xl">
          <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-rose-500/15 text-rose-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-ink">画布渲染遇到异常</h2>
          <p className="mt-1.5 break-all text-xs leading-relaxed text-muted">
            {this.state.message}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition hover:opacity-90"
            >
              刷新页面
            </button>
            <button
              type="button"
              onClick={this.handleRetry}
              className="rounded-xl border border-line-strong bg-surface-2 px-4 py-2 text-xs font-medium text-ink transition hover:bg-fill-hover"
            >
              重试渲染
            </button>
            <button
              type="button"
              onClick={() => void this.handleResetAll()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface-2 px-4 py-2 text-xs font-medium text-muted transition hover:text-ink"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置本地画布
            </button>
          </div>
        </div>
      </div>
    );
  }
}
