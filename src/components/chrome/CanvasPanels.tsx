import { exportReviewPosterPng } from "@core/exportImage.ts";
import type { DirectionItem } from "@core/types.ts";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, RefreshCw, Sparkles } from "lucide-react";
import {
  formatCreditBalance,
  formatCredits,
  isUnlimitedCredits,
  needsCloudAuth,
} from "@core/platform.ts";
import { useId, useMemo, useState } from "react";
import { sourceLabel, planArtworkMix } from "@core/directions.ts";
import { renderArtworkSvg, type ArtworkSpec } from "@core/posterSvg.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export function PosterPreview({ art }: { art: ArtworkSpec }) {
  const id = useId();
  const markup = useMemo(() => renderArtworkSvg(art, null, id), [art, id]);
  return (
    <div
      className="pointer-events-none [&_svg]:block [&_svg]:h-auto [&_svg]:w-full"
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

function formatPhotoRole(scope: string, required: boolean): { tag: string; detail: string } {
  if (required || /编辑主图|作为主图|已有原稿/.test(scope)) {
    return { tag: "主图", detail: "作为底图（必选）" };
  }
  const dims = scope
    .replace(/^只作参考\s*·?\s*/, "")
    .split("·")
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    tag: "参考",
    detail: dims.length ? `仅参考${dims.join("、")}` : "仅参考风格",
  };
}

function summarizeModelInfo(baseUrl: string, model: string): string {
  const parts = model
    .split("·")
    .map((s) => s.trim())
    .filter(Boolean);
  // Platform label format: "均衡 · 原图编辑 · 火山方舟 / model · 最多 15 点 · 3 张"
  if (parts.length >= 3 && /(?:Formo|Altera)\s*平台/.test(baseUrl)) {
    const quality = parts[0];
    const countPart = parts.find((p) => /^\d+\s*张$/.test(p));
    return [quality ? `${quality}档位` : "", countPart ? `生成 ${countPart}` : ""]
      .filter(Boolean)
      .join(" · ");
  }
  return model || baseUrl;
}

export function ImageApproval({ onOpenAuth }: { onOpenAuth?: () => void } = {}) {
  const approval = useCanvasStore((s) => s.approval);
  const baseUrl = useCanvasStore((s) => s.aiConfig.baseUrl);
  const service = useCanvasStore((s) => s.service);
  const available = service?.usage.available;
  const needsLogin = needsCloudAuth(service);
  const refresh = useCanvasStore((s) => s.refreshPlatform);
  const [omitted, setOmitted] = useState<{ forApproval: number | null; indexes: number[] }>({
    forApproval: null,
    indexes: [],
  });
  if (!approval) return null;
  const excluded = omitted.forApproval === approval.id ? omitted.indexes : [];
  const { photos, model, resolve, estimate, breakdown, fullImage, attachment } = approval;
  const selected = photos.length - excluded.length;
  const unlimited = isUnlimitedCredits(available);
  const over =
    !unlimited && estimate !== undefined && available !== undefined && estimate > available;
  const summaryText = summarizeModelInfo(baseUrl, model);
  const balanceText = formatCreditBalance(available);

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) resolve(false);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-canvas/75 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[min(92vw,660px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-3xl border border-line-strong bg-surface p-7 shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between gap-3">
            <Dialog.Title className="flex items-center gap-2 text-[16px] font-semibold tracking-tight text-ink">
              <Sparkles className="h-4 w-4 text-accent-bright" />
              <span>确认开始生成</span>
            </Dialog.Title>
            {photos.length > 0 && (
              <span className="rounded-lg border border-line bg-well px-2.5 py-1 text-[11.5px] font-medium text-ink-2">
                已选 {selected} / {photos.length} 张图
              </span>
            )}
          </div>

          <Dialog.Description className="mt-2 text-[12.5px] leading-relaxed text-muted">
            {selected
              ? fullImage
                ? "确认后将把下方勾选的图片发送给 AI 进行本次生成，你可以取消勾选不需要的参考图。"
                : "确认后将把下方勾选的图片预览发送给 AI 辅助规划，你可以随时取消不需要的参考图。"
              : "本次仅发送你的文字需求，不会上传任何本地图片。"}
            {attachment ? ` 同时会附带文档「${attachment}」中的文字内容。` : ""}
          </Dialog.Description>

          {/* Clean aligned summary card */}
          <div className="mt-4 divide-y divide-line/70 rounded-xl border border-line bg-well/80 text-xs">
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <span className="shrink-0 text-muted">生成方案</span>
              <span className="truncate font-medium text-ink">{summaryText}</span>
            </div>
            {breakdown && breakdown.length > 0 && (
              <div className="space-y-1.5 px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-muted">分项模型与硬封顶明细</div>
                {breakdown.map((item, idx) => (
                  <div
                    key={`${item.task}-${idx}`}
                    className="flex items-start justify-between gap-2 text-[11.5px]"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-medium text-ink">{item.label}</span>
                      <span className="ml-1.5 text-muted">
                        {item.provider} / {item.model}
                      </span>
                      {item.backup && (
                        <span className="block text-[10.5px] text-muted">
                          限流时备用 {item.backup}（不超封顶）
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 tabular-nums text-ink-2">
                      {item.unitPrice} × 最多 {item.quantity} {item.unitLabel} = 最多{" "}
                      <strong className="text-ink">{formatCredits(item.maxCost)}</strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {estimate !== undefined ? (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="shrink-0 text-muted">总计上限（硬封顶）</span>
                <div className="flex items-center gap-2.5">
                  <span className="font-semibold text-ink">最多 {formatCredits(estimate)}</span>
                  {balanceText && (
                    <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] text-ink-2">
                      {unlimited ? "当前：无限积分" : `今日剩余 ${balanceText}`}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="shrink-0 text-muted">计费说明</span>
                <div className="flex items-center gap-2">
                  <span className="text-ink-2">使用自定义接口，费用以服务商账单为准</span>
                  {balanceText && (
                    <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] text-ink-2">
                      {unlimited ? "当前：无限积分" : `今日剩余 ${balanceText}`}
                    </span>
                  )}
                </div>
              </div>
            )}
            <div className="flex items-center justify-between gap-3 px-3.5 py-2 text-[11px] text-ink-2">
              <span className="shrink-0 text-muted">保障说明</span>
              <span className="text-right">按实际成功结算，超限自动停止 · 失败退回积分</span>
            </div>
          </div>

          {needsLogin && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              <span>使用云端 AI 生成需要先登录账号（本机混搭与排版可免登录使用）。</span>
              {onOpenAuth && (
                <button
                  type="button"
                  onClick={() => {
                    resolve(false);
                    onOpenAuth();
                  }}
                  className="shrink-0 rounded-lg bg-primary px-2.5 py-1 text-[11.5px] font-medium text-primary-foreground transition hover:opacity-90"
                >
                  去登录
                </button>
              )}
            </div>
          )}

          {over && !needsLogin && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
              <span>当前剩余积分不足，请减少生成方向数或稍后再试。</span>
              <button
                type="button"
                onClick={() => void refresh()}
                className="inline-flex shrink-0 items-center gap-1 font-medium text-amber-200 underline-offset-2 hover:underline"
              >
                <RefreshCw className="h-3 w-3" />
                刷新积分
              </button>
            </div>
          )}

          {/* Image cards grid */}
          {photos.length > 0 && (
            <div
              className={`mt-4 grid gap-3 ${photos.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}
            >
              {photos.map((p, i) => {
                const checked = !excluded.includes(i);
                const { tag, detail } = formatPhotoRole(p.scope, p.required);
                const isPrimary = tag === "主图";
                return (
                  <button
                    key={i}
                    type="button"
                    disabled={p.required}
                    onClick={() => {
                      if (p.required) return;
                      setOmitted({
                        forApproval: approval.id,
                        indexes: checked ? [...excluded, i] : excluded.filter((n) => n !== i),
                      });
                    }}
                    className={`group flex flex-col overflow-hidden rounded-xl border text-left transition ${
                      checked
                        ? isPrimary
                          ? "border-white/35 bg-well"
                          : "border-line-strong bg-well hover:border-white/40"
                        : "border-line/70 bg-well/40 opacity-55 hover:opacity-80"
                    } ${p.required ? "cursor-default" : "cursor-pointer"}`}
                  >
                    <div className="flex h-32 w-full items-center justify-center bg-canvas/55 p-2.5">
                      <img
                        className="max-h-full max-w-full rounded-lg object-contain"
                        src={p.image}
                        alt={detail}
                      />
                    </div>
                    <div className="flex w-full items-center gap-2 border-t border-line/70 px-3 py-2.5">
                      <span
                        aria-hidden="true"
                        className={`grid h-4 w-4 shrink-0 place-items-center rounded border transition ${
                          checked
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-line-strong bg-surface text-transparent"
                        }`}
                      >
                        <Check className="h-3 w-3 stroke-[2.5]" />
                      </span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          isPrimary
                            ? "bg-primary text-primary-foreground"
                            : "bg-surface-2 text-ink-2"
                        }`}
                      >
                        {tag}
                      </span>
                      <span className="truncate text-[11.5px] text-ink-2">{detail}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Aligned footer actions */}
          <div className="mt-5 flex items-center justify-end gap-2.5 border-t border-line/70 pt-4">
            <button
              type="button"
              onClick={() => resolve(false)}
              className="inline-flex h-9 items-center justify-center rounded-xl border border-line bg-surface-2 px-4 text-[13px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
            >
              取消
            </button>
            <button
              type="button"
              disabled={over || needsLogin}
              className="inline-flex h-9 items-center justify-center rounded-xl bg-primary px-5 text-[13px] font-medium text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
              onClick={() =>
                resolve(
                  true,
                  photos.map((_, i) => i).filter((i) => !excluded.includes(i)),
                )
              }
            >
              {!photos.length
                ? "开始生成"
                : excluded.length === photos.length
                  ? "仅发送文字需求"
                  : "开始生成"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function MixPanel() {
  const { layout, color } = useCanvasStore((s) => s.crossMix);
  const clear = useCanvasStore((s) => s.clearCrossMix);
  const apply = useCanvasStore((s) => s.composeCrossBranchMix);
  const [pct, setPct] = useState(60);
  const [gray, setGray] = useState(false);
  const plan = useMemo(() => layout && color && planArtworkMix(layout, color), [layout, color]);
  const result = plan?.artwork;
  if (!layout && !color) return null;
  const valid =
    layout && color && result && !layout.artwork.isAiGeneratedImage && !layout.artwork.nativeSize;
  return (
    <aside
      aria-label="混搭预览"
      className="altera-glass fixed right-4 top-[76px] z-30 max-h-[calc(100dvh-166px)] w-[min(280px,90vw)] overflow-auto rounded-2xl border border-line-strong p-4 text-xs text-ink shadow-2xl"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <b className="text-sm">混搭预览</b>
          <span className="rounded-md border border-jade/30 bg-jade/10 px-1.5 py-0.5 text-[10px] font-medium text-jade">
            快速换色
          </span>
        </div>
        <button className="rounded-lg p-1 text-ink-2 hover:bg-fill-hover" onClick={clear}>
          取消
        </button>
      </div>
      <div className="space-y-1">
        <p className="text-jade">
          留版式　{layout ? sourceLabel(layout) + " · " + layout.concept : "请在方向卡选择版式"}
        </p>
        <p className="text-accent-bright">
          借配色　{color ? sourceLabel(color) + " · " + color.concept : "请在方向卡选择配色"}
        </p>
      </div>
      {(layout?.artwork.isAiGeneratedImage || layout?.artwork.nativeSize) && (
        <p className="mt-3 rounded-lg border border-line bg-surface-2/80 p-2 leading-relaxed text-ink-2">
          整张位图不支持直接快速换色。如需融合位图画面与配色，请使用画布中的「混搭」节点执行视觉融合，或改选可编辑版式。
        </p>
      )}
      {valid && (
        <>
          <div
            className={
              "relative mx-auto my-3 max-w-52 overflow-hidden rounded-lg " +
              (gray ? "grayscale" : "")
            }
          >
            <PosterPreview art={layout.artwork} />
            <div
              className="absolute inset-0"
              style={{ clipPath: "inset(0 " + (100 - pct) + "% 0 0)" }}
            >
              <PosterPreview art={result} />
            </div>
            {pct > 0 && pct < 100 && (
              <div
                className="absolute inset-y-0 w-0.5 bg-primary shadow"
                style={{ left: pct + "%" }}
              />
            )}
          </div>
          <input
            type="range"
            aria-label="组合稿显示比例"
            className="w-full accent-accent"
            value={pct}
            onChange={(e) => setPct(Number(e.target.value))}
          />
          <div className="flex justify-between text-ink-2">
            <button onClick={() => setPct(0)}>底稿</button>
            <button aria-pressed={gray} onClick={() => setGray(!gray)}>
              {gray ? "恢复色彩" : "去色比较"}
            </button>
            <button onClick={() => setPct(100)}>组合稿</button>
          </div>
          <p className="mt-3 leading-relaxed text-ink-2">
            保留版式稿的文字、位置与主图。已锁定本次来源版本，换版后需重新点选。
          </p>
          {plan?.blocked && (
            <p role="alert" className="mt-2 text-rose-400">
              {plan.blocked}
            </p>
          )}
          {plan?.note && <p className="mt-2 text-jade">{plan.note}</p>}
          <button
            disabled={!!plan?.blocked}
            className="mt-3 w-full rounded-xl bg-primary py-2 font-medium text-primary-foreground disabled:opacity-50"
            onClick={apply}
          >
            确认生成组合稿 D
          </button>
        </>
      )}
    </aside>
  );
}

export function ReviewDialog() {
  const candidates = useCanvasStore((s) => s.review);
  return candidates ? <ReviewSelection items={candidates} /> : null;
}

function ReviewSelection({ items }: { items: DirectionItem[] }) {
  const close = useCanvasStore((s) => s.closeReview);
  const project = useCanvasStore((s) => s.projectName);
  const toast = useCanvasStore((s) => s.showToast);
  const [order, setOrder] = useState<number[]>(items.length <= 4 ? items.map((_, i) => i) : []);
  const [note, setNote] = useState("");
  const [light, setLight] = useState(true);
  const [reasons, setReasons] = useState(false);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true);
    try {
      await exportReviewPosterPng(
        project,
        order.map((i) => ({ ...items[i]!, rationale: reasons ? items[i]!.rationale : "" })),
        { light, note },
      );
      close();
      toast("已导出评审图");
    } catch (e) {
      toast(e instanceof Error ? e.message : "导出失败");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !saving) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[min(94vw,1180px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-3xl border border-line bg-surface text-ink shadow-2xl">
          <Dialog.Title className="border-b border-line px-7 py-5 text-xl font-medium">
            评审对比长图
          </Dialog.Title>
          <fieldset disabled={saving} className="grid min-w-0 gap-7 p-6 lg:grid-cols-[1.6fr_1fr]">
            <section
              className={`min-w-0 rounded-2xl p-5 lg:p-8 ${light ? "bg-[#f5f4ef] text-[#191918]" : "bg-canvas text-ink"}`}
            >
              <h3 className="mb-7 truncate text-xl font-medium">{project} · 设计方向评审对比</h3>
              {order.length ? (
                <div
                  className="grid gap-3"
                  style={{ gridTemplateColumns: "repeat(" + order.length + ",minmax(0,1fr))" }}
                >
                  {order.map((i) => {
                    const item = items[i]!;
                    return (
                      <div key={i} className="min-w-0">
                        <div className="overflow-hidden rounded-lg">
                          <PosterPreview art={item.artwork} />
                        </div>
                        <p className="my-3 text-sm font-medium break-words">
                          {item.label}　{item.concept}
                        </p>
                        <div className="mb-4 flex h-3 overflow-hidden rounded">
                          {item.artwork.colors.slice(0, 5).map((color, j) => (
                            <span key={j} className="flex-1" style={{ backgroundColor: color }} />
                          ))}
                        </div>
                        {reasons && (
                          <p className="text-xs leading-5 opacity-80">{item.rationale}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-16 text-center text-sm text-muted">选择方向后，在这里预览顺序</p>
              )}
              {note.trim() && (
                <div className="mt-5 border-t border-current/15 pt-5 text-sm">
                  <strong>评审备注</strong>
                  <p className="mt-2 whitespace-pre-wrap break-all leading-6">{note.trim()}</p>
                </div>
              )}
            </section>
            <div className="min-w-0">
              <h3 className="text-lg font-medium">已选方向　{order.length} / 4</h3>
              <Dialog.Description className="mt-2 mb-5 text-sm leading-6 text-ink-2">
                按点选顺序从左到右排列，再次点击可移除。
              </Dialog.Description>
              <div className="grid max-h-[40dvh] gap-2 overflow-y-auto">
                {items.map((item, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={order.includes(i)}
                    className="flex min-w-0 items-center gap-4 rounded-xl border border-line bg-well px-4 py-2 text-sm hover:bg-fill-hover aria-pressed:border-line-strong"
                    onClick={() => {
                      if (order.includes(i)) setOrder(order.filter((n) => n !== i));
                      else if (order.length < 4) setOrder([...order, i]);
                      else toast("请先移除一份选稿");
                    }}
                  >
                    <span className="w-9 shrink-0 overflow-hidden rounded">
                      <PosterPreview art={item.artwork} />
                    </span>
                    <span className="mr-auto truncate">
                      {item.label}　{item.concept}
                    </span>
                    <span
                      className={`grid size-6 shrink-0 place-items-center rounded-md border border-line ${order.includes(i) ? "bg-primary text-primary-foreground" : ""}`}
                    >
                      {order.includes(i) ? order.indexOf(i) + 1 : ""}
                    </span>
                  </button>
                ))}
              </div>
              <label className="mt-5 block text-sm">
                评审备注（选填）
                <textarea
                  rows={3}
                  maxLength={180}
                  placeholder="写下希望团队重点评审的内容…"
                  className="mt-2 block w-full rounded-xl border border-line bg-well p-3 text-sm"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <div className="my-5 flex flex-wrap items-center gap-5 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!light}
                    onChange={(e) => setLight(!e.target.checked)}
                  />
                  深色底图
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={reasons}
                    onChange={(e) => setReasons(e.target.checked)}
                  />
                  附上设计理由
                </label>
              </div>
              <div className="flex justify-end gap-3 border-t border-line pt-5">
                <button type="button" onClick={close} className="studio-action">
                  取消
                </button>
                <button
                  type="button"
                  disabled={!order.length}
                  onClick={() => void submit()}
                  className="studio-action studio-primary"
                >
                  {saving ? "处理中…" : "导出长图 · " + order.length + " 张"}
                </button>
              </div>
            </div>
          </fieldset>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function CompareButton({ items }: { items: DirectionItem[] }) {
  const [snapshot, setSnapshot] = useState<DirectionItem[] | null>(null);
  const [pair, setPair] = useState([0, 1]);
  const [gray, setGray] = useState(false);
  return (
    <Dialog.Root
      open={!!snapshot}
      onOpenChange={(open) => {
        if (open) {
          setPair([0, 1]);
          setGray(false);
        }
        setSnapshot(open ? items : null);
      }}
    >
      <Dialog.Trigger className="rounded-lg border border-line px-2 py-1 text-ink-2 hover:bg-fill-hover">
        并排对比
      </Dialog.Trigger>
      {snapshot && (
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-canvas/75 backdrop-blur-xl" />
          <Dialog.Content
            className="nodrag nopan nowheel fixed left-1/2 top-1/2 z-50 max-h-[92dvh] w-[min(94vw,1160px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-3xl border border-line bg-surface p-7 text-sm text-ink shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-4">
              <Dialog.Title className="mr-auto font-semibold">并排对比</Dialog.Title>
              <button onClick={() => setPair([...pair].reverse())}>交换左右</button>
              <button aria-pressed={gray} onClick={() => setGray(!gray)}>
                {gray ? "恢复色彩" : "去色比较"}
              </button>
              <Dialog.Close>关闭</Dialog.Close>
            </div>
            <Dialog.Description className="my-3 text-xs text-ink-2">
              固定打开时的版本，切换任意一侧比较。去色时隐藏概念和理由。
            </Dialog.Description>
            <div className="grid grid-cols-2 gap-4">
              {pair.map((index, side) => {
                const item = snapshot[index]!;
                return (
                  <div key={side} className="min-w-0">
                    <select
                      aria-label={side ? "右侧方向" : "左侧方向"}
                      className="mb-3 w-full rounded-lg border border-line bg-well p-2"
                      value={index}
                      onChange={(e) => {
                        const value = Number(e.target.value);
                        setPair(pair.map((n, i) => (i === side ? value : n === value ? index : n)));
                      }}
                    >
                      {snapshot.map((d, i) => (
                        <option key={i} value={i}>
                          {d.label} v{d.version ?? 1} {gray ? "" : d.concept}
                        </option>
                      ))}
                    </select>
                    <div className={"[&_svg]:max-h-[62dvh] " + (gray ? "grayscale" : "")}>
                      <PosterPreview art={item.artwork} />
                    </div>
                    {!gray && <p className="mt-2 text-xs text-ink-2">{item.rationale}</p>}
                  </div>
                );
              })}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );
}
