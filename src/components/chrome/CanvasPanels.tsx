import { exportReviewPosterPng } from "@core/exportImage.ts";
import type { DirectionItem } from "@core/types.ts";
import * as Dialog from "@radix-ui/react-dialog";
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

export function ImageApproval() {
  const approval = useCanvasStore((s) => s.approval);
  const baseUrl = useCanvasStore((s) => s.aiConfig.baseUrl);
  const available = useCanvasStore((s) => s.service?.usage.available);
  const refresh = useCanvasStore((s) => s.refreshPlatform);
  const [omitted, setOmitted] = useState<{ forApproval: number | null; indexes: number[] }>({
    forApproval: null,
    indexes: [],
  });
  if (!approval) return null;
  const excluded = omitted.forApproval === approval.id ? omitted.indexes : [];
  const { photos, model, resolve, estimate, fullImage, attachment } = approval;
  const selected = photos.length - excluded.length;
  const over = estimate !== undefined && available !== undefined && estimate > available;
  const upload = selected
    ? fullImage
      ? "将发送任务信息和高分辨率主图。"
      : "将发送任务信息及所选图片的缩略图。"
    : "仅发送任务信息，不上传图片。";
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) resolve(false);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-canvas/70" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[min(92vw,480px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-2xl border border-line-strong bg-surface p-5 shadow-2xl">
          <Dialog.Title className="text-base font-semibold text-ink">
            {selected ? "确认发送 " + selected + " 张图片" : "确认使用模型"}
          </Dialog.Title>
          <Dialog.Description className="my-2 break-all text-xs leading-relaxed text-ink-2">
            {baseUrl} · {model}
            {attachment && <><br />本次任务会使用附件「{attachment}」的正文，请确认可发送给模型。</>}
            <br />
            {estimate !== undefined
              ? (available !== undefined ? "今日剩余 " + available + " 点。" : "") + upload
              : upload + "模型服务可能收费，费用以服务商账单为准。" +
                (selected ? "执行图像编辑时另发送高分辨率主图。" : "")}
          </Dialog.Description>
          {over && (
            <p className="mb-3 text-xs text-amber-500">
              当前额度不足，请减少数量或稍后再试。
              <button className="underline" onClick={() => void refresh()}>
                刷新用量
              </button>
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {photos.map((p, i) => (
              <label key={i} className="rounded-xl bg-well p-2 text-xs text-ink-2">
                <img
                  className="mb-2 h-24 w-full rounded-lg object-contain"
                  src={p.image}
                  alt={"参考 " + (i + 1)}
                />
                <input
                  type="checkbox"
                  disabled={p.required}
                  checked={!excluded.includes(i)}
                  onChange={(e) =>
                    setOmitted({
                      forApproval: approval.id,
                      indexes: e.target.checked
                        ? excluded.filter((n) => n !== i)
                        : [...excluded, i],
                    })
                  }
                />{" "}
                {i + 1} · {p.scope}
                {p.required ? "（必选）" : ""}
              </label>
            ))}
          </div>
          <div className="mt-4 flex justify-end gap-3 text-sm">
            <button className="px-2 text-ink-2" onClick={() => resolve(false)}>
              取消
            </button>
            <button
              disabled={over}
              className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
              onClick={() =>
                resolve(
                  true,
                  photos.map((_, i) => i).filter((i) => !excluded.includes(i)),
                )
              }
            >
              {!photos.length
                ? "确认发送"
                : excluded.length === photos.length
                  ? "仅发送任务信息"
                  : "确认发送"}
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
      <div className="mb-2 flex items-center justify-between">
        <b className="text-sm">混搭预览</b>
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
        <p className="mt-3">整张位图无法替换独立配色，请选择可编辑版式。</p>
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
          {plan?.blocked && <p role="alert" className="mt-2 text-rose-400">{plan.blocked}</p>}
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
  const [reasons, setReasons] = useState(false);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true);
    try {
      await exportReviewPosterPng(
        project,
        order.map((i) => ({ ...items[i]!, rationale: reasons ? items[i]!.rationale : "" })),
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
        <Dialog.Overlay className="fixed inset-0 z-50 bg-canvas/70" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[min(92vw,760px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-2xl border border-line bg-surface p-5 text-ink shadow-2xl">
          <Dialog.Title className="text-base font-semibold">{project} · 评审选稿</Dialog.Title>
          <Dialog.Description className="my-2 text-xs text-ink-2">
            按点选顺序从左到右排列，最多 4 张。再次点击可移除。导出包含项目名、预览、概念名与色板。
          </Dialog.Description>
          <fieldset disabled={saving}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {items.map((item, i) => (
                <button
                  key={i}
                  aria-pressed={order.includes(i)}
                  className="rounded-xl border border-line bg-well p-2 text-xs aria-pressed:border-accent-bright"
                  onClick={() => {
                    if (order.includes(i)) setOrder(order.filter((n) => n !== i));
                    else if (order.length < 4) setOrder([...order, i]);
                    else toast("请先移除一份选稿");
                  }}
                >
                  <PosterPreview art={item.artwork} />
                  <div className="my-2">
                    {order.includes(i) ? order.indexOf(i) + 1 + " · " : ""}
                    {item.label}　{item.concept}
                  </div>
                  {reasons && <p className="text-ink-2">{item.rationale}</p>}
                </button>
              ))}
            </div>
            <p className="my-4 text-xs text-accent-bright">
              顺序　{order.map((i) => items[i]!.label).join(" → ") || "尚未选稿"}
            </p>
            <div className="flex items-center justify-end gap-4 text-sm">
              <label className="mr-auto">
                <input
                  type="checkbox"
                  checked={reasons}
                  onChange={(e) => setReasons(e.target.checked)}
                />{" "}
                附上设计理由
              </label>
              <button onClick={close}>取消</button>
              <button
                disabled={!order.length}
                onClick={() => void submit()}
                className="rounded-lg bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
              >
                {saving ? "处理中…" : "导出 " + order.length + " 张"}
              </button>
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
          <Dialog.Overlay className="fixed inset-0 z-50 bg-canvas/75" />
          <Dialog.Content
            className="nodrag nopan nowheel fixed left-1/2 top-1/2 z-50 max-h-[92dvh] w-[min(94vw,960px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-2xl border border-line bg-surface p-5 text-sm text-ink shadow-2xl"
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
