import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { clearWorkspaceInIndexedDb } from "@core/persistence.ts";
import { confirmAction } from "./ConfirmDialog.tsx";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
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
    console.error("[Altera ErrorBoundary]", error, info.componentStack);
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: "" });
  };

  handleResetAll = async () => {
    const ok = await confirmAction({
      title: "重置所有本地数据？",
      description: "将永久删除当前浏览器中的画布和收藏，确定继续？",
      confirmLabel: "确认清除",
      destructive: true,
    });
    if (!ok) return;
    try {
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
          <div className="mt-5 flex items-center justify-center gap-2.5">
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition hover:opacity-90"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              清空缓存并重置画布
            </button>
          </div>
        </div>
      </div>
    );
  }
}
