import { Component, Suspense, type ReactNode } from "react";

// Keep a failed panel import local. Other cards and their unsaved drafts stay mounted.
export class DeferredPanel extends Component<{ children: ReactNode; onClose: () => void }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed)
      return (
        <div role="alert" className="nodrag nopan rounded-xl bg-surface p-4 text-xs text-ink">
          无法打开面板，请保存后刷新页面。
          <button className="ml-2 text-accent-bright" onClick={() => {
            this.props.onClose();
            this.setState({ failed: false });
          }}>关闭</button>
        </div>
      );
    return (
      <Suspense fallback={<div role="status" className="altera-fade-in p-4 text-xs text-muted">正在加载面板…</div>}>
        <div className="altera-panel-enter">{this.props.children}</div>
      </Suspense>
    );
  }
}
