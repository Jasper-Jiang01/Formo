import { variants, variantNames, type LayoutVariant } from "@/features/exploration/posterLayouts.ts";
import { explicitLayer, requestedColor, resolveTask } from "@core/imageTask.ts";
import { Sparkles } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { LAYER_LABELS, renderArtworkSvg, type ArtworkSpec, type LayerKey } from "@core/posterSvg.ts";
import type { DraftProps } from "./draftProps.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const ALL_LAYERS: LayerKey[] = ["title", "sub", "cta", "badge", "bg"];

export function ArtworkInspector({ draft, setDraft, sourceChanged, selectedLayer, setSelectedLayer }: DraftProps & {
  sourceChanged: boolean;
  selectedLayer: LayerKey;
  setSelectedLayer: (key: LayerKey) => void;
}) {
  const showToast = useCanvasStore((s) => s.showToast);
  const [localCmd, setLocalCmd] = useState("");
  if (!draft.artwork) return null;

  const updateArtwork = (patch: Partial<ArtworkSpec>) => {
    if (!draft.artwork) return;
    setDraft({ ...draft, artwork: { ...draft.artwork, ...patch } });
  };

  const setLayerColor = (layer: LayerKey, hex: string) => {
    if (!draft.artwork) return;
    setDraft({
      ...draft,
      artwork: {
        ...draft.artwork,
        layerColors: { ...(draft.artwork.layerColors || {}), [layer]: hex },
      },
    });
  };

  const getLayerColor = (art: ArtworkSpec, layer: LayerKey): string => {
    if (art.layerColors?.[layer]) return art.layerColors[layer]!;
    if (layer === "bg") return art.bg;
    if (layer === "cta" || layer === "badge") return art.accent;
    return art.fg;
  };

  const applyLocalInstruction = () => {
    if (!draft.artwork || !localCmd.trim()) return;
    const phrase = localCmd.trim();
    const named = explicitLayer(phrase);
    if (named && named !== selectedLayer)
      return showToast("请先选择「" + LAYER_LABELS[named] + "」图层");
    if (
      draft.artwork.mode === "visual" ||
      (!named && resolveTask(phrase) === "edit" && !/^(改成|换成|改为|调成|变成)/.test(phrase))
    )
      return showToast("此处只修改选中的海报图层，请从图片卡片进入精准修图");
    const hexMatch = requestedColor(phrase);
    const quotedText = phrase.match(/[「“"【](.+?)[」”"】]/)?.[1];

    const nextArt: ArtworkSpec = structuredClone(draft.artwork);
    let changed = false;

    if (hexMatch) {
      nextArt.layerColors = {
        ...(nextArt.layerColors || {}),
        [selectedLayer]: hexMatch!,
      };
      changed = true;
    }
    if (quotedText && selectedLayer !== "bg") {
      nextArt[selectedLayer] = quotedText.slice(0, 32);
      changed = true;
    }
    if (!changed) {
      showToast("未识别颜色或引号内文字，如：把按钮改成橙色，或「立即预约」");
      return;
    }
    setDraft({
      ...draft,
      artwork: nextArt,
      reason: `局部调整「${LAYER_LABELS[selectedLayer]}」：${phrase}`,
    });
    setLocalCmd("");
    showToast(`已仅修改「${LAYER_LABELS[selectedLayer]}」，其他区域保持不变`);
  };

  const handleSvgClick = (e: MouseEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest("[data-layer]") as HTMLElement | null;
    const key = el?.dataset.layer as LayerKey | undefined;
    if (key && ALL_LAYERS.includes(key)) {
      setSelectedLayer(key);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-[1.05fr_1fr]">
      {/* Left: Interactive SVG Canvas */}
      <div>
        <div
          onClick={handleSvgClick}
          className="overflow-hidden rounded-xl border border-line-strong bg-well p-2"
          dangerouslySetInnerHTML={{
            __html: renderArtworkSvg(draft.artwork, selectedLayer, "dialog").replace(
              "<svg ",
              '<svg style="width:100%;max-height:54vh;height:auto;display:block;margin:0 auto" ',
            ),
          }}
        />
        <p className="mt-2 text-center text-[11.5px] text-muted">
          {draft.artwork.mode === "visual"
            ? "纯视觉稿不叠加文字"
            : "点击标题、按钮、背景或角标进行局部修改"}
        </p>
      </div>

      {/* Right: Selected Layer Inspector */}
      <div className="space-y-4">
        {draft.editLink && (
          <p className="rounded-lg bg-well px-3 py-2 text-xs leading-relaxed text-ink-2">
            {sourceChanged
              ? "来源已变化，当前草稿仍可导出。请重新打开编辑卡后再保存。"
              : "保存后这张卡将成为独立稿，后续换版不会改动它。"}
          </p>
        )}
        {draft.artwork.mode === "visual" ? (
          <p className="text-muted">
            当前稿件没有独立的可编辑图层。选择原始图片后可使用精准修图。
          </p>
        ) : (
          <>
            <label className="flex items-center justify-between text-xs font-semibold text-ink-2">
              版式变体
              <select
                className="rounded-lg border border-line bg-well px-2 py-1 text-ink"
                value={draft.artwork.layoutVariant ?? "classic"}
                onChange={(e) => updateArtwork({ layoutVariant: e.target.value as LayoutVariant })}
              >
                {variants.map((key) => <option key={key} value={key}>{variantNames[key]}</option>)}
              </select>
            </label>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                选择要局部修改的图层
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_LAYERS.filter(
                  (layer) => draft.artwork?.mode !== "visual" || layer === "bg",
                ).map((layer) => (
                  <button
                    key={layer}
                    type="button"
                    onClick={() => setSelectedLayer(layer)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      selectedLayer === layer
                        ? "border-accent-bright bg-accent/25 text-white"
                        : "border-line bg-well text-muted hover:text-white"
                    }`}
                  >
                    {LAYER_LABELS[layer]}
                  </button>
                ))}
              </div>
            </div>

            {selectedLayer !== "bg" && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                  {LAYER_LABELS[selectedLayer]}文案
                </label>
                <input
                  aria-label={LAYER_LABELS[selectedLayer] + "文案"}
                  value={draft.artwork[selectedLayer] || ""}
                  onChange={(e) =>
                    updateArtwork({
                      [selectedLayer]: e.target.value,
                    } as Partial<ArtworkSpec>)
                  }
                  className="w-full rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                {LAYER_LABELS[selectedLayer]}颜色（仅改此图层）
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={getLayerColor(draft.artwork, selectedLayer)}
                  onChange={(e) => setLayerColor(selectedLayer, e.target.value)}
                  className="h-9 w-12 cursor-pointer rounded-lg border border-line bg-well p-0.5"
                />
                <div className="flex flex-1 gap-1.5">
                  {(draft.artwork.colors || []).slice(0, 5).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setLayerColor(selectedLayer, c)}
                      style={{ background: c }}
                      title={c}
                      className="h-8 flex-1 rounded-md border border-white/15 transition hover:scale-105"
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                一句话局部微调（仅作用于「{LAYER_LABELS[selectedLayer]}」）
              </label>
              <div className="flex gap-2">
                <input
                  value={localCmd}
                  onChange={(e) => setLocalCmd(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      applyLocalInstruction();
                    }
                  }}
                  placeholder="如：改成橙色 / 改成「立即预约」"
                  className="flex-1 rounded-xl border border-line bg-well px-3 py-2 text-xs text-white focus:border-accent-bright focus:outline-none"
                />
                <button
                  type="button"
                  onClick={applyLocalInstruction}
                  className="inline-flex items-center gap-1 rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs font-semibold text-ink-2 transition hover:border-line-strong hover:text-ink"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  应用
                </button>
              </div>
            </div>
          </>
        )}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-ink-2">
            设计 / 修改说明
          </label>
          <input
            value={draft.reason || ""}
            onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
            className="w-full rounded-xl border border-line bg-well px-3 py-2 text-xs text-ink-2 focus:border-accent-bright focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
}
