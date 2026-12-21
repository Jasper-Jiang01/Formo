import { ChevronDown, ChevronUp } from "lucide-react";
import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import { exportReviewPosterPng } from "@core/exportImage.ts";
import type { DirectionItem } from "@core/types.ts";
import * as Dialog from "@radix-ui/react-dialog";
import { CreditDialog } from "@/components/ui/CreditDialog.tsx";
import { creditShortfall, needsCloudAuth } from "@core/platform.ts";
import { useEffect, useId, useMemo, useState } from "react";
import { sourceLabel, planArtworkMix } from "@core/directions.ts";
import { renderArtworkSvg, type ArtworkSpec } from "@core/posterSvg.ts";
import { openCreditPacks, useCanvasStore } from "@/store/canvasStore.ts";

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

export function ImageApproval({ onOpenAuth }: { onOpenAuth?: () => void } = {}) {
  const approval = useCanvasStore((s) => s.approval);
  const service = useCanvasStore((s) => s.service);
  const showToast = useCanvasStore((s) => s.showToast);
  const available = service?.usage.available;
  const needsLogin = needsCloudAuth(service);
  const missing = creditShortfall(approval?.estimate, available);

  useEffect(() => {
    if (!approval) return;
    if (needsLogin) {
      approval.resolve(false);
      showToast("请先登录后使用云端 AI 生成");
      onOpenAuth?.();
      return;
    }
    if (approval.alreadyConfirmed && !missing) approval.resolve(true);
  }, [approval, missing, needsLogin, onOpenAuth, showToast]);

  if (!approval || needsLogin || (approval.alreadyConfirmed && !missing))
    return null;
  const { photos, attachment, breakdown } = approval;
  const summary = [
    approval.description,
    photos.length && breakdown?.length
      ? `发送 ${photos.length} 张${approval.fullImage ? "图片" : "缩略图"}`
      : undefined,
    attachment && `含附件「${attachment}」`,
  ].filter(Boolean).join(" · ");
  return (
    <CreditDialog
      key={approval.id}
      title={approval.title}
      description={summary}
      photos={photos}
      imageNotice={approval.imageNotice}
      cost={approval.estimate}
      available={available}
      onRecharge={openCreditPacks}
      model={approval.model}
      breakdown={breakdown}
      confirmLabel={approval.confirmLabel}
      onCancel={() => approval.resolve(false)}
      onConfirm={() => approval.resolve(true)}
    />
  );
}

export function MixPanel() {
  const desktop = useDesktopCanvas();
  const selection = useCanvasStore((s) => s.crossMix);
  const { layout, color } = selection;
  const [collapsed, setCollapsed] = useState<typeof selection>();
  const clear = useCanvasStore((s) => s.clearCrossMix);
  const apply = useCanvasStore((s) => s.composeCrossBranchMix);
  const [pct, setPct] = useState(60);
  const [gray, setGray] = useState(false);
  const plan = useMemo(() => layout && color && planArtworkMix(layout, color), [layout, color]);
  const result = plan?.artwork;
  if (!layout && !color) return null;
  if (desktop && collapsed === selection) {
    return (
      <button type="button" className="altera-glass fixed top-[84px] right-4 z-30 flex items-center gap-2 rounded-xl border border-line-strong px-4 py-3 text-xs text-ink"
        aria-label="展开混搭预览" onClick={() => setCollapsed(undefined)}>
        混搭预览 · {color ? color.label + " 配色" : "待选配色"} + {layout ? layout.label + " 版式" : "待选版式"}
        <ChevronDown size={15} />
      </button>
    );
  }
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
            {desktop && layout && color ? color.label + " 配色 + " + layout.label + " 版式" : "快速换色"}
          </span>
        </div>
        {desktop && (
          <button type="button" aria-label="收起混搭预览" onClick={() => setCollapsed(selection)}
            className="ml-auto rounded-lg p-1 text-ink-2 hover:bg-fill-hover">
            <ChevronUp size={15} />
          </button>
        )}
        <button className="rounded-lg p-1 text-ink-2 hover:bg-fill-hover" onClick={clear}>
          取消
        </button>
      </div>
      <div className="space-y-1">
        <p className="text-jade">
          留版式　{layout ? sourceLabel(layout) + (layout.concept ? " · " + layout.concept : "") : "选中一稿，点击「用此版式」"}
        </p>
        <p className="text-accent-bright">
          借配色　{color ? sourceLabel(color) + (color.concept ? " · " + color.concept : "") : "选中一稿，点击「用此配色」"}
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
