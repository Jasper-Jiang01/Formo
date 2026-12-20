import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import { Plus, Trash2, Upload } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { BoardImages } from "./BoardImages.tsx";
import type { DraftProps } from "./draftProps.ts";

interface ImageDraftProps extends DraftProps {
  reading: boolean;
  handleImageUpload: (
    event: ChangeEvent<HTMLInputElement>,
    target: "asset" | "style",
  ) => Promise<void>;
}

const ROLES = ["只作参考", "作为主图", "Logo", "已有原稿"];
const STRENGTH_OPTIONS = ["轻微借鉴", "适中融合", "高度贴合"];

export function AssetFields({ draft, setDraft, reading, handleImageUpload }: ImageDraftProps) {
  const desktop = useDesktopCanvas();
  return (
    <>
      {draft.image && (
        <img
          src={draft.image}
          alt={draft.name || ""}
          className="h-44 w-full rounded-xl border border-line bg-well object-contain"
        />
      )}
      <div
        className={
          draft.image
            ? "flex items-center gap-3"
            : "flex min-h-48 flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-line-strong bg-well"
        }
      >
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-xs font-semibold text-ink-2 transition hover:border-line-strong hover:text-ink">
          <Upload className="h-3.5 w-3.5" />
          {draft.image ? "上传 / 替换图片" : "上传参考图"}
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
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">参考图名称</label>
        <input
          value={draft.name || ""}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          className="w-full rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
        />
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">图片用途</label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-3">
          {ROLES.filter((r) => !desktop || r !== "已有原稿").map((r) => (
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
        {desktop && <details className="mt-2 text-xs text-ink-2" open={draft.role === "已有原稿" || undefined}>
          <summary className="cursor-pointer">高级用途{draft.role === "已有原稿" && " · 已有原稿"}</summary>
          <button type="button" aria-pressed={draft.role === "已有原稿"}
            className="mt-2 rounded-lg border border-line px-3 py-2 aria-pressed:bg-fill-selected"
            onClick={() => setDraft({ ...draft, role: "已有原稿" })}>已有原稿 · 优先在这张图上修改</button>
        </details>}
      </div>
    </>
  );
}

export function BoardFields({ draft, setDraft, reading, handleImageUpload }: ImageDraftProps) {
  const [newTag, setNewTag] = useState("");
  return (
    <>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">参考名称</label>
        <input
          value={draft.name || ""}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          className="w-full rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
        />
      </div>
      <div className="flex items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-xs font-semibold text-ink-2 transition hover:border-line-strong hover:text-ink">
          <Upload className="h-3.5 w-3.5" />
          {(draft.images || []).length ? "替换参考图" : "上传参考图"}
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={reading}
            onChange={(e) => void handleImageUpload(e, "style")}
          />
        </label>
        <span className="text-xs text-muted">单张风格参考图</span>
      </div>
      <fieldset disabled={reading}>
        <BoardImages node={draft} update={(patch) => setDraft({ ...draft, ...patch })} compact />
      </fieldset>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">氛围与材质标签</label>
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
  );
}
