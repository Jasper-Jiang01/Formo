import type { CanvasNode } from "@core/types.ts";
import type { QualityReport } from "@core/imageQuality.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const CRITICAL_WARNING_RE = /短边小于|接近纯色|直接复制了(?:参考图|情绪板)/;

export function QualityNote({ report, detailed = false }: { report?: QualityReport; detailed?: boolean }) {
  if (!report) return null;
  const warnings = detailed
    ? report.warnings
    : report.warnings.filter((w) => CRITICAL_WARNING_RE.test(w));
  if (!detailed && warnings.length === 0) return null;
  return (
    <div
      className={
        "mt-1 text-[11px] leading-relaxed " + (warnings.length ? "text-amber-500" : "text-jade")
      }
      role="status"
    >
      {warnings.length ? warnings.join(" · ") : "未检测到新增文字"}
      {detailed && report.subjectChange != null && report.backgroundChange != null && (
        <div className="text-muted">
          估算变化 · 主体 {report.subjectChange}% · 背景 {report.backgroundChange}%
        </div>
      )}
    </div>
  );
}

export function VersionList({ node }: { node: CanvasNode }) {
  const restore = useCanvasStore((s) => s.viewVersion);
  if (!node.versions || node.versions.length < 2) return null;
  return (
    <details
      className="nodrag nopan nowheel mb-2 rounded-xl border border-line bg-well p-2 text-[11px] text-ink-2"
      onClick={(e) => e.stopPropagation()}
    >
      <summary className="cursor-pointer">
        版本树 · 当前 v{node.currentVersion} / {node.versions.length}
      </summary>
      <p className="my-2 text-muted">回看不调用模型。继续修改会从所选版本分支。</p>
      <div className="max-h-48 space-y-1 overflow-y-auto">
        {node.versions.map(({ parent, label, data }, i) => {
          const image = data.artwork?.image || data.directions?.[0]?.artwork.image;
          return (
            <button
              type="button"
              key={i}
              disabled={node.status === "running"}
              aria-pressed={i + 1 === node.currentVersion}
              className="flex w-full items-center gap-2 rounded-md p-1 text-left hover:bg-surface-2 aria-pressed:bg-accent/10 aria-pressed:text-accent-bright"
              onClick={() => restore(node.id, i + 1)}
            >
              {image && <img alt="" className="h-8 w-8 rounded object-contain" src={image} />}
              <span className="truncate">
                {parent ? "v" + parent + " → " : ""}v{i + 1} · {label}
              </span>
            </button>
          );
        })}
      </div>
    </details>
  );
}
