import { editInputChanged } from "@core/editInputs.ts";
import { explicitLayer, requestedColor, resolveTask } from "@core/imageTask.ts";
import { BoardImages } from "./BoardImages.tsx";
import { readImages, appendToBoard, asReference } from "@core/references.ts";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, Lock, Plus, Sparkles, Trash2, Upload, X } from "lucide-react";
import { useEffect, useState, type ChangeEvent, type MouseEvent } from "react";
import { exportArtworkAsPng, exportArtworkAsSvg } from "@core/exportImage.ts";
import { NODE_META } from "@core/graph.ts";
import { analyzeImageSource } from "@core/imageAnalyzer.ts";
import {
  LAYER_LABELS,
  renderArtworkSvg,
  type ArtworkSpec,
  type LayerKey,
} from "@core/posterSvg.ts";
import type { CanvasNode } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const ROLES = ["只作参考", "作为主图", "Logo", "已有原稿"];
const LAYOUT_OPTIONS = ["大图沉浸", "票面分区", "杂志分栏", "模块网格"];
const RATIO_OPTIONS = ["3:4", "1:1", "16:9", "9:16"];
const STRENGTH_OPTIONS = ["轻微借鉴", "适中融合", "高度贴合"];
const ALL_LAYERS: LayerKey[] = ["title", "sub", "cta", "badge", "bg"];

const PRESET_PALETTES: { name: string; colors: string[] }[] = [
  { name: "月夜紫", colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"] },
  { name: "落日橙", colors: ["#211B19", "#6E2E1D", "#FF7749", "#FFB685", "#FFF1DA"] },
  { name: "松林绿", colors: ["#0D1F1C", "#1B433B", "#14B8A6", "#6EE7D8", "#E6FAF6"] },
];

export function NodeEditDialog() {
  const editingNodeId = useCanvasStore((s) => s.editingNodeId);
  const node = useCanvasStore(
    (s) => s.pendingEdit || s.nodes.find((n) => n.id === s.editingNodeId),
  );
  const closeEditor = useCanvasStore((s) => s.closeEditor);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const showToast = useCanvasStore((s) => s.showToast);

  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<CanvasNode | null>(null);
  const [selectedLayer, setSelectedLayer] = useState<LayerKey>("cta");
  const [localCmd, setLocalCmd] = useState("");
  const [newTag, setNewTag] = useState("");
  const [newIdea, setNewIdea] = useState("");

  useEffect(() => {
    setDraft(node ? structuredClone(node.editLink ? { ...node, reason: "" } : node) : null);
    setSelectedLayer(node?.artwork?.mode === "visual" ? "bg" : "cta");
    setLocalCmd("");
    setNewTag("");
    setNewIdea("");
  }, [editingNodeId]);

  if (!node || !draft) return null;

  const meta = NODE_META[draft.kind];

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>, target: "asset" | "style") => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length || reading) return;
    setReading(true);
    try {
      if (target === "asset") {
        const item = asReference(await analyzeImageSource(files[0]!));
        setDraft((d) => (d ? { ...d, ...item, dimensions: d.dimensions } : d));
      } else {
        const { images, failed } = await readImages(files);
        const { patch, added, overflow } = appendToBoard(draft, images);
        if (overflow.length)
          return showToast("本次未添加，请先腾出位置或分批选择，情绪板最多 4 张");
        if (failed.length || added !== images.length)
          showToast(failed.length ? "读取失败：" + failed.join("、") : "已跳过重复图片");
        setDraft((d) => (d ? { ...d, ...patch } : d));
      }
    } catch {
      showToast("图片读取失败");
    } finally {
      setReading(false);
    }
  };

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

  const sourceChanged = editInputChanged(draft, node);
  const handleSave = () => {
    if (sourceChanged) return;
    const { note, ratio, layouts, directionCount, frameMode } = draft;
    const patch =
      draft.kind === "generate" ? { note, ratio, layouts, directionCount, frameMode } : draft;
    updateNode(draft.id, patch, `已保存「${meta.label}」节点修改`);
    closeEditor();
  };

  const setDirectionCount = (directionCount: number) => setDraft({ ...draft, directionCount });
  const isSplitEdit = draft.kind === "edit" && Boolean(draft.artwork);

  return (
    <Dialog.Root open={Boolean(draft)} onOpenChange={(open) => !open && closeEditor()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm" />
        <Dialog.Content
          className={`altera-glass fixed top-1/2 left-1/2 z-50 max-h-[88vh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[22px] border border-line p-6 text-ink shadow-[0_24px_64px_rgba(0,0,0,0.65)] focus:outline-none ${
            isSplitEdit ? "w-[min(860px,94vw)]" : "w-[min(560px,92vw)]"
          }`}
        >
          {/* Header */}
          <div className="mb-5 flex items-center justify-between border-b border-line pb-4">
            <div className="flex items-center gap-2.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: meta.color }} />
              <Dialog.Title className="text-base font-semibold text-ink">
                {isSplitEdit
                  ? `局部编辑 · 当前选中「${LAYER_LABELS[selectedLayer]}」`
                  : `编辑「${meta.label}」节点`}
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                aria-label="关闭"
                className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Body by Node Kind */}
          <div className="space-y-4 text-sm">
            {draft.kind === "brief" && (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    项目 / 活动标题
                  </label>
                  <input
                    value={draft.title || ""}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      const syncedLocked =
                        draft.lockedFacts && draft.lockedFacts.title === (draft.title || "")
                          ? { ...draft.lockedFacts, title: nextTitle }
                          : draft.lockedFacts;
                      const lockedCount = syncedLocked
                        ? Object.values(syncedLocked).filter((v) => v?.trim()).length
                        : draft.lockedCount;
                      setDraft({
                        ...draft,
                        title: nextTitle,
                        lockedFacts: syncedLocked,
                        lockedCount,
                      });
                    }}
                    className="w-full rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">需求描述</label>
                  <textarea
                    rows={4}
                    value={draft.text || ""}
                    onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                    className="w-full resize-y rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-ink-2">
                      <Lock className="h-3 w-3 text-accent-bright" />
                      已锁定事实（AI 探索时必须原样保留，留空表示不锁定）
                    </label>
                    {Object.values(draft.lockedFacts || {}).some((v) => v?.trim()) && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            lockedFacts: { title: "", sub: "", badge: "", cta: "" },
                            lockedCount: 0,
                          })
                        }
                        className="rounded-md px-1.5 py-0.5 text-[11px] text-muted transition hover:bg-surface-2 hover:text-rose-400"
                      >
                        一键清空
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      value={draft.lockedFacts?.title || ""}
                      onChange={(e) => {
                        const lockedFacts = { ...(draft.lockedFacts || {}), title: e.target.value };
                        const lockedCount = Object.values(lockedFacts).filter((v) =>
                          v?.trim(),
                        ).length;
                        setDraft({ ...draft, lockedFacts, lockedCount });
                      }}
                      placeholder="锁定活动标题（如：月球漫游）"
                      className="rounded-lg border border-line bg-well px-2.5 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
                    />
                    <input
                      value={draft.lockedFacts?.sub || ""}
                      onChange={(e) => {
                        const lockedFacts = { ...(draft.lockedFacts || {}), sub: e.target.value };
                        const lockedCount = Object.values(lockedFacts).filter((v) =>
                          v?.trim(),
                        ).length;
                        setDraft({ ...draft, lockedFacts, lockedCount });
                      }}
                      placeholder="锁定时间地点"
                      className="rounded-lg border border-line bg-well px-2.5 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
                    />
                    <input
                      value={draft.lockedFacts?.badge || ""}
                      onChange={(e) => {
                        const lockedFacts = { ...(draft.lockedFacts || {}), badge: e.target.value };
                        const lockedCount = Object.values(lockedFacts).filter((v) =>
                          v?.trim(),
                        ).length;
                        setDraft({ ...draft, lockedFacts, lockedCount });
                      }}
                      placeholder="锁定期号 / 角标（如：NO. 07）"
                      className="rounded-lg border border-line bg-well px-2.5 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
                    />
                    <input
                      value={draft.lockedFacts?.cta || ""}
                      onChange={(e) => {
                        const lockedFacts = { ...(draft.lockedFacts || {}), cta: e.target.value };
                        const lockedCount = Object.values(lockedFacts).filter((v) =>
                          v?.trim(),
                        ).length;
                        setDraft({ ...draft, lockedFacts, lockedCount });
                      }}
                      placeholder="锁定按钮文案（如：立即报名）"
                      className="rounded-lg border border-line bg-well px-2.5 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    创意切入点（点选切换，可新增）
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(draft.ideas || []).map((idea) => (
                      <button
                        key={idea}
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, idea: draft.idea === idea ? "" : idea })
                        }
                        className={`rounded-full border px-2.5 py-1 text-xs transition ${
                          draft.idea === idea
                            ? "border-accent-bright bg-accent/25 text-white"
                            : "border-line-strong bg-well text-ink-2 hover:border-accent-bright"
                        }`}
                      >
                        {idea}
                      </button>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <input
                      value={newIdea}
                      onChange={(e) => setNewIdea(e.target.value)}
                      placeholder="新增创意切入点，如：胶片颗粒"
                      className="flex-1 rounded-lg border border-line bg-well px-3 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newIdea.trim();
                        if (!clean) return;
                        setDraft({
                          ...draft,
                          ideas: [...new Set([...(draft.ideas || []), clean])],
                          idea: clean,
                        });
                        setNewIdea("");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-surface-2 px-3 py-1.5 text-xs text-ink-2 hover:text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      添加
                    </button>
                  </div>
                </div>
              </>
            )}

            {draft.kind === "asset" && (
              <>
                {draft.image && (
                  <img
                    src={draft.image}
                    alt={draft.name || ""}
                    className="h-44 w-full rounded-xl border border-line bg-well object-contain"
                  />
                )}
                <div className="flex items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-accent-bright/40 bg-accent/18 px-3.5 py-2 text-xs font-semibold text-[#e0d8ff] transition hover:bg-accent/30 hover:text-white">
                    <Upload className="h-3.5 w-3.5" />
                    上传 / 替换图片
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={reading}
                      onChange={(e) => void handleImageUpload(e, "asset")}
                    />
                  </label>
                  <span className="text-xs text-muted">自动提取 5 色阶 OKLab 色彩基因</span>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    参考图名称
                  </label>
                  <input
                    value={draft.name || ""}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="w-full rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">图片用途</label>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {ROLES.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setDraft({ ...draft, role: r })}
                        className={`rounded-lg border py-2 text-xs font-medium transition ${
                          draft.role === r
                            ? "border-accent-bright bg-accent/25 text-white"
                            : "border-line bg-well text-muted hover:text-white"
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {draft.kind === "palette" && (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">色板名称</label>
                  <input
                    value={draft.name || ""}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="w-full rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    快速切换内置色集
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {PRESET_PALETTES.map((p) => (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            name: p.name,
                            colors: [...p.colors],
                            lockColor: p.colors[2],
                          })
                        }
                        className="rounded-xl border border-line bg-well p-2 text-left transition hover:border-accent-bright"
                      >
                        <div className="mb-1.5 flex h-5 overflow-hidden rounded">
                          {p.colors.map((c) => (
                            <span key={c} className="flex-1" style={{ background: c }} />
                          ))}
                        </div>
                        <span className="text-xs font-medium text-ink-2">{p.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    手动调色与锁定主色
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {(draft.colors || []).map((c, idx) => (
                      <div
                        key={idx}
                        className="flex flex-col items-center gap-1 rounded-xl border border-line bg-well p-1.5"
                      >
                        <input
                          type="color"
                          value={c}
                          onChange={(e) => {
                            const next = [...(draft.colors || [])];
                            const old = next[idx];
                            next[idx] = e.target.value;
                            setDraft({
                              ...draft,
                              colors: next,
                              lockColor: draft.lockColor === old ? e.target.value : draft.lockColor,
                            });
                          }}
                          className="h-9 w-12 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              lockColor: draft.lockColor === c ? "" : c,
                            })
                          }
                          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] ${
                            draft.lockColor === c
                              ? "bg-accent/30 text-white"
                              : "text-muted hover:text-white"
                          }`}
                        >
                          <Lock className="h-2.5 w-2.5" />
                          {draft.lockColor === c ? "主色" : "锁定"}
                        </button>
                      </div>
                    ))}
                    {(draft.colors?.length ?? 0) < 8 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, colors: [...(draft.colors || []), "#8b74ff"] })
                        }
                        className="grid h-16 w-12 place-items-center rounded-xl border border-dashed border-line-strong text-muted hover:border-accent-bright hover:text-white"
                        title="新增色块"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

            {draft.kind === "layout" && (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    构图骨架（可多选，分给不同方向）
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {LAYOUT_OPTIONS.map((opt) => {
                      const active = (draft.layouts || []).includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            const cur = draft.layouts || [];
                            const next = active
                              ? cur.length > 1
                                ? cur.filter((x) => x !== opt)
                                : cur
                              : [...cur, opt];
                            setDraft({ ...draft, layouts: next });
                          }}
                          className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                            active
                              ? "border-accent-bright bg-accent/20 text-white"
                              : "border-line bg-well text-muted hover:text-white"
                          }`}
                        >
                          {active ? "✓ " : ""}
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">画幅比例</label>
                  <div className="grid grid-cols-4 gap-2">
                    {RATIO_OPTIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            ratio: r,
                            ...(draft.kind === "generate" && draft.mode === "visual"
                              ? { frameMode: draft.frameMode === "extend" ? "extend" : "crop" }
                              : {}),
                          })
                        }
                        className={`rounded-lg border py-2 text-xs font-semibold transition ${
                          draft.ratio === r
                            ? "border-accent-bright bg-accent/25 text-white"
                            : "border-line bg-well text-muted hover:text-white"
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {draft.kind === "style" && (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    情绪板名称
                  </label>
                  <input
                    value={draft.name || ""}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="w-full rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-accent-bright/40 bg-accent/18 px-3.5 py-2 text-xs font-semibold text-[#e0d8ff] transition hover:bg-accent/30 hover:text-white">
                    <Upload className="h-3.5 w-3.5" />
                    添加参考图
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      multiple
                      disabled={reading}
                      onChange={(e) => void handleImageUpload(e, "style")}
                    />
                  </label>
                  <span className="text-xs text-muted">
                    当前 {(draft.images || []).length} / 4 张
                  </span>
                </div>
                <fieldset disabled={reading}>
                  <BoardImages node={draft} update={(patch) => setDraft({ ...draft, ...patch })} />
                </fieldset>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    氛围与材质标签
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(draft.tags || []).map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-400/12 px-2.5 py-1 text-xs text-cyan-300"
                      >
                        {t}
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({ ...draft, tags: (draft.tags || []).filter((x) => x !== t) })
                          }
                          className="text-cyan-300/70 hover:text-white"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <input
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      placeholder="新增风格标签，如：胶片颗粒"
                      className="flex-1 rounded-lg border border-line bg-well px-3 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newTag.trim();
                        if (!clean) return;
                        setDraft({ ...draft, tags: [...new Set([...(draft.tags || []), clean])] });
                        setNewTag("");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-surface-2 px-3 py-1.5 text-xs text-ink-2 hover:text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      添加
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">参考强度</label>
                  <div className="grid grid-cols-3 gap-2">
                    {STRENGTH_OPTIONS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setDraft({ ...draft, strength: s })}
                        className={`rounded-lg border py-2 text-xs font-medium transition ${
                          draft.strength === s
                            ? "border-accent-bright bg-accent/25 text-white"
                            : "border-line bg-well text-muted hover:text-white"
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {draft.kind === "generate" && (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    探索方向数量
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {[1, 2, 3, 4].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setDirectionCount(cnt)}
                        className={`rounded-lg border py-2 text-xs font-semibold transition ${
                          (draft.directionCount || draft.directions?.length || 3) === cnt
                            ? "border-accent-bright bg-accent/25 text-white"
                            : "border-line bg-well text-muted hover:text-white"
                        }`}
                      >
                        {cnt} 个方向
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    画幅比例（内置于探索）
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {RATIO_OPTIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            ratio: r,
                            ...(draft.kind === "generate" && draft.mode === "visual"
                              ? { frameMode: draft.frameMode === "extend" ? "extend" : "crop" }
                              : {}),
                          })
                        }
                        className={`rounded-lg border py-2 text-xs font-semibold transition ${
                          (draft.ratio || "3:4") === r
                            ? "border-accent-bright bg-accent/25 text-white"
                            : "border-line bg-well text-muted hover:text-white"
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    构图骨架锁定（可多选，分给不同方向）
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {LAYOUT_OPTIONS.map((opt) => {
                      const cur = draft.layouts || ["大图沉浸", "票面分区", "杂志分栏"];
                      const active = cur.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? cur.length > 1
                                ? cur.filter((x) => x !== opt)
                                : cur
                              : [...cur, opt];
                            setDraft({ ...draft, layouts: next });
                          }}
                          className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                            active
                              ? "border-accent-bright bg-accent/20 text-white"
                              : "border-line bg-well text-muted hover:text-white"
                          }`}
                        >
                          {active ? "✓ " : ""}
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                    本次额外要求或禁忌
                  </label>
                  <textarea
                    rows={3}
                    value={draft.note || ""}
                    onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                    placeholder="例：突出月夜沉浸感，不要加过多小字…"
                    className="w-full resize-y rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
                  />
                </div>
              </>
            )}

            {/* Split-Pane Interactive Local Region Editor for "编辑" */}
            {draft.kind === "edit" && draft.artwork && (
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
                            className="inline-flex items-center gap-1 rounded-xl border border-accent-bright/40 bg-accent/20 px-3 py-2 text-xs font-semibold text-[#e0d8ff] hover:bg-accent/35 hover:text-white"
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
            )}
          </div>

          {/* Footer */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            <div className="flex gap-2">
              {isSplitEdit && draft.artwork && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void exportArtworkAsPng(
                        draft.artwork!,
                        draft.artwork!.title || "altera-design",
                        2,
                      )
                        .then(() => showToast("已导出 2× 高清 PNG 图片"))
                        .catch((err) => showToast(err.message || "导出失败"))
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-400/12 px-3.5 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-400/22 hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    导出高清 PNG
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void exportArtworkAsSvg(
                        draft.artwork!,
                        draft.artwork!.title || "altera-design",
                      )
                        .then(() => showToast("已导出矢量 SVG 文件"))
                        .catch((err) => showToast(err.message || "导出失败"))
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface-2 px-3 py-2 text-xs font-medium text-ink-2 transition hover:text-white"
                  >
                    导出 SVG
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-xl border border-line-strong bg-surface-2 px-4 py-2 text-xs font-semibold text-ink-2 transition hover:text-white"
                >
                  取消
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={reading || sourceChanged}
                onClick={handleSave}
                className="rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
              >
                保存修改
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
