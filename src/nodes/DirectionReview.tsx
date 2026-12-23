import { useMemo, useState } from "react";
import { CheckCheck, MessageSquare, ThumbsUp } from "lucide-react";
import { feedbackOptions, inspectDirection, type Feedback } from "@core/agentAssist.ts";
import type { CanvasNode } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export function DirectionReview({ node, index }: { node: CanvasNode; index: number }) {
  const [open, setOpen] = useState(false);
  const dir = node.directions?.[index];
  const rate = useCanvasStore(s => s.rateDirection);
  const retry = useCanvasStore(s => s.retryDirectionSlot);
  const cloud = useCanvasStore(s => s.aiConfig.enabled);
  const reason = useCanvasStore(s => s.agentNotes?.feedback?.find(f =>
    f.nodeId === node.id && f.directionId === dir?.id)?.reason);
  const select = useCanvasStore(s => s.selectDirectionTarget);
  const reports = useMemo(() => (node.directions ?? []).map(inspectDirection), [node.directions]);
  const report = reports[index];
  if (!dir) {
    const flagged = reports.findIndex(r => r.issues.length);
    const target = node.directions?.[flagged];
    if (!target) return null;
    return (
      <button type="button" className="nodrag nopan mx-4 mb-2 text-[11px] text-node-accent hover:underline"
        onClick={() => select(node.id, target.id, false)}>
        {reports.filter(r => r.issues.length).length} 稿有自检提醒 · 查看 {target.label} →
      </button>
    );
  }
  if (!dir || !report) return null;
  const { issues, checks } = report;
  const chip = "inline-flex items-center gap-1 rounded-lg px-2 py-1.5 hover:bg-node-chip-hover hover:text-node-ink aria-pressed:bg-node-chip aria-pressed:text-node-accent";
  const options = (Object.keys(feedbackOptions) as Feedback[]).filter(key =>
    key !== "like" && !(key === "text" && dir.artwork.mode === "visual"));
  return (
    <div className="nodrag nopan mx-4 mb-2 rounded-xl border border-node-border px-2 py-1.5 text-[11px] text-node-ink-2"
      onPointerDown={e => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={chip}>
          <CheckCheck size={14} />
          {dir.label} · {issues.length ? `自检提醒 ${issues.length} 项` : `已自检 ${checks.length} 项`}
        </button>
        <button type="button" className={chip + " ml-auto"} aria-pressed={reason === "like"}
          onClick={() => rate(node.id, dir.id, "like")}><ThumbsUp size={12} />满意</button>
        <button type="button" className={chip} aria-expanded={open} onClick={() => setOpen(!open)}>
          <MessageSquare size={12} />{reason && reason !== "like" ? feedbackOptions[reason]?.[0] : "反馈"}
        </button>
      </div>
      {open && <div className="space-y-2 px-2 pb-2 pt-1">
        {issues.map(text => <p className="text-node-ink" key={text}>{text}</p>)}
        <p>{checks.length ? "检查范围 · " + checks.join("、") : "暂无可检查的图层"}
          {dir.artwork.image && dir.artwork.quality?.ocr !== "checked" ? "。未识别图片内文字。" : ""}</p>
        <div className="flex flex-wrap gap-1">
          {options.map(key => <button key={key} type="button" className={chip} aria-pressed={reason === key}
            onClick={() => rate(node.id, dir.id, key)}>{feedbackOptions[key][0]}</button>)}
        </div>
        <p>反馈仅保存在本项目，再点一次可撤回。</p>
        {reason && reason !== "like" && cloud && !node.branchBase && !dir.error && (
          <div className="flex items-center justify-between gap-2">
            <span>{feedbackOptions[reason]?.[1]}</span>
            <button type="button" className={chip + " shrink-0 bg-node-chip text-node-ink"}
              onClick={() => void retry(node.id, index)}>按反馈换一版</button>
          </div>
        )}
      </div>}
    </div>
  );
}
