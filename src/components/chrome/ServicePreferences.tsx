import {
  qualityNames,
  taskNames,
  type Quality,
  type CloudTask,
  type ServiceMode,
} from "@core/platform.ts";
import { qualityRequiredTierLabel } from "@core/subscriptions.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { Lock, RefreshCw } from "lucide-react";

const hints = { fast: "优先响应速度", balanced: "日常创作", high: "优先画面细节" };
const states: Record<string, string> = {
  ready: "完成",
  running: "预留中",
  partial: "部分完成",
  failed: "未完成",
  unknown: "已释放",
  cancelled: "已取消",
};

export function ServicePreferences({
  mode,
  quality,
  onChange,
}: {
  mode: ServiceMode;
  quality: Quality;
  onChange: (q: Quality) => void;
}) {
  const service = useCanvasStore((s) => s.service);
  const error = useCanvasStore((s) => s.serviceError);
  const refresh = useCanvasStore((s) => s.refreshPlatform);
  const routes = service?.catalog[quality] ?? {};
  const usage = service?.usage;
  if (mode === "local")
    return (
      <div className="rounded-xl border border-line bg-well p-4 text-xs leading-6 text-ink-2">
        <p className="text-sm font-semibold text-ink">仅在本机处理</p>
        可排版、取色、调色、抠图和导出。画布内容不会发送给云端模型。需要生成新图片时，可切回智能选择。
      </div>
    );
  return (
    <div className="space-y-4 text-xs">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-medium text-ink-2">生成偏好</h3>
          {service?.tier && (
            <span className="rounded-md border border-line bg-well px-1.5 py-0.5 text-[10.5px] text-ink-2">
              当前方案：{service.tier.label}
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(qualityNames) as Quality[]).map((q) => {
            const locked =
              Boolean(service?.tier) && !service!.tier!.allowedQualities.includes(q);
            return (
              <button
                key={q}
                type="button"
                disabled={locked}
                aria-pressed={q === quality}
                title={locked ? `需升级订阅后解锁「${qualityNames[q]}」档位` : undefined}
                onClick={() => onChange(q)}
                className="rounded-xl border border-line bg-well px-2.5 py-3 text-left text-ink-2 transition hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:border-accent-bright aria-pressed:bg-fill-selected aria-pressed:text-ink"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[13px] font-semibold">{qualityNames[q]}</span>
                  {locked && <Lock className="h-3 w-3 shrink-0 text-muted" />}
                </div>
                <span className="mt-1 block text-[11px] text-muted">{hints[q]}</span>
                <span className="mt-1.5 inline-block rounded bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted">
                  {qualityRequiredTierLabel(q)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <section className="rounded-xl border border-line bg-well px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-ink">
            {Object.keys(routes).length ? "按任务选择模型" : "当前使用本机处理"}
          </h3>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-muted hover:text-ink"
            onClick={() => void refresh()}
          >
            <RefreshCw size={12} />
            刷新
          </button>
        </div>
        {Object.keys(routes).length ? (
          <>
            <p className="mt-2 text-ink-2 leading-5">
              {(Object.keys(routes) as CloudTask[]).map((task) => taskNames[task]).join("、")}
            </p>
            <details className="mt-2">
              <summary className="cursor-pointer text-ink-2 hover:text-ink">查看模型和用量</summary>
              {(Object.keys(routes) as CloudTask[]).map((task) => {
                const offer = routes[task]!;
                return (
                  <div
                    key={task}
                    className="mt-2 flex items-start gap-3 border-t border-line pt-2 leading-5 text-ink-2"
                  >
                    <span className="shrink-0">{taskNames[task]}</span>
                    <span className="min-w-0 flex-1 break-all">
                      {offer.provider} · {offer.model}
                      {offer.backup && (
                        <span className="block text-[11px] text-muted">
                          限流时备用 {offer.backup}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      最多 {offer.units} 点 / {task === "plan" || task === "vision" ? "次" : "张"}
                    </span>
                  </div>
                );
              })}
            </details>
            <p className="mt-2 text-[11px] leading-5 text-muted">
              不同偏好可能使用同一模型。发送前可确认模型和预计用量。
            </p>
          </>
        ) : (
          <p className="mt-2 leading-5 text-ink-2">
            {error ??
              (service
                ? "此偏好下暂未接入云端模型。可继续排版、调色、抠图和导出，接入后按此偏好选模。"
                : "正在读取平台能力…")}
          </p>
        )}
      </section>
      {usage && service?.maxTask !== 0 && (
        <section className="space-y-2">
          <h3 className="font-medium text-ink">
            今日试用剩余{" "}
            <strong className="text-jade tabular-nums">
              {usage.available} / {usage.limit}
            </strong>{" "}
            点{usage.held ? " · 已预留 " + usage.held + " 点" : ""}
          </h3>
          <p className="leading-5 text-ink-2">
            单次上限 {service?.maxTask} 点，每日北京时间零点重置。按服务端返回的有效结果计点。
          </p>
          {usage.recent.length > 0 && (
            <details>
              <summary className="cursor-pointer text-ink-2">今日最近用量</summary>
              {usage.recent.map((r) => (
                <p key={r.id} className="mt-2 flex gap-2 text-ink-2">
                  <span>
                    {taskNames[r.task]} · {states[r.status] ?? r.status}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-muted" title={r.model}>
                    {r.backup ? "备用 · " : ""}
                    {r.model}
                  </span>
                  <span>{r.units} 点</span>
                </p>
              ))}
            </details>
          )}
        </section>
      )}
    </div>
  );
}
