import { getInspirationPalettes } from "@core/inspirationPalettes.ts";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  Copy,
  Lock,
  Palette,
  Pencil,
  Pipette,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HexColorPicker } from "react-colorful";
import {
  BUILTIN_PALETTES,
  getContrastRatio,
  hexToRgb,
  normalizeHex,
  type PalettePreset,
} from "@core/paletteTools.ts";

interface BrowserEyeDropper {
  open: () => Promise<{ sRGBHex: string }>;
}

declare global {
  interface Window {
    EyeDropper?: new () => BrowserEyeDropper;
  }
}

export function PaletteColorEditorPanel({
  initialHex,
  onApply,
  onClose,
}: {
  initialHex: string;
  onApply: (nextHex: string, lockAfterEdit: boolean) => void;
  onClose: () => void;
}) {
  const [color, setColor] = useState(() => initialHex.toUpperCase());
  const [hexInput, setHexInput] = useState(() => initialHex.toUpperCase());
  const [lockAfter, setLockAfter] = useState(true);
  const nativeColorRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const up = initialHex.toUpperCase();
    setColor(up);
    setHexInput(up);
  }, [initialHex]);

  const rgb = hexToRgb(color);
  const contrastWhite = getContrastRatio("#FFFFFF", color);
  const contrastDark = getContrastRatio("#111110", color);
  const bestContrast = Math.max(contrastWhite, contrastDark);
  const bestLabel = contrastWhite >= contrastDark ? "配白字" : "配黑字";

  const handlePickerChange = (next: string) => {
    const up = next.toUpperCase();
    setColor(up);
    setHexInput(up);
  };

  const handleHexChange = (val: string) => {
    setHexInput(val);
    const norm = normalizeHex(val);
    if (norm) setColor(norm);
  };

  const handleEyeDropper = async () => {
    if (typeof window !== "undefined" && typeof window.EyeDropper === "function") {
      try {
        const dropper = new window.EyeDropper();
        const result = await dropper.open();
        const norm = normalizeHex(result.sRGBHex);
        if (norm) handlePickerChange(norm);
        return;
      } catch {
        // User cancelled native eyedropper
        return;
      }
    }
    nativeColorRef.current?.click();
  };

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="altera-glass altera-toolbar-enter nodrag nopan absolute top-0 left-[calc(100%+20px)] z-30 w-[274px] rounded-[24px] border-[1.5px] border-node-border bg-node-bg/96 p-4 text-xs text-node-ink"
    >
      <div className="mb-3 flex items-center justify-between border-b border-line pb-2.5">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
          <Pipette className="h-3.5 w-3.5 text-accent-bright" />
          编辑颜色
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭编辑颜色"
          className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* react-colorful Pro HSV Picker */}
      <div className="altera-color-picker">
        <HexColorPicker color={color} onChange={handlePickerChange} />
      </div>

      {/* HEX Input + Native EyeDropper */}
      <div className="mt-3 flex items-center gap-1.5">
        <span className="grid h-8 shrink-0 place-items-center rounded-xl border border-line bg-well px-2.5 text-[11px] font-medium text-ink-2">
          HEX
        </span>
        <input
          value={hexInput}
          onChange={(e) => handleHexChange(e.target.value)}
          className="h-8 min-w-0 flex-1 rounded-xl border border-line bg-well px-2.5 font-mono text-[12px] text-ink focus:border-accent-bright focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void handleEyeDropper()}
          title="全屏吸管取色"
          aria-label="全屏吸管取色"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-line bg-well text-ink-2 transition hover:border-accent-bright hover:text-accent-bright"
        >
          <Pipette className="h-3.5 w-3.5" />
        </button>
        <input
          ref={nativeColorRef}
          type="color"
          value={color}
          onChange={(e) => handleHexChange(e.target.value)}
          className="sr-only"
        />
      </div>

      {/* RGB + WCAG Contrast Readout */}
      <div className="mt-2.5 flex items-center justify-between px-0.5 font-mono text-[11px] text-muted">
        <div className="flex items-center gap-2.5">
          <span>
            R <strong className="font-normal text-ink-2">{rgb.r}</strong>
          </span>
          <span>
            G <strong className="font-normal text-ink-2">{rgb.g}</strong>
          </span>
          <span>
            B <strong className="font-normal text-ink-2">{rgb.b}</strong>
          </span>
        </div>
        <span
          className={`rounded-md px-1.5 py-0.5 text-[10px] ${
            bestContrast >= 4.5 ? "bg-jade/15 text-jade" : "bg-amber-500/15 text-amber-400"
          }`}
        >
          {bestLabel} {bestContrast}:1
        </span>
      </div>

      {/* Before -> After + Lock After Edit */}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
        <div className="flex items-center gap-1.5">
          <span
            className="h-6 w-6 rounded-lg border border-white/15"
            style={{ background: initialHex }}
            title={`原色 ${initialHex}`}
          />
          <ArrowRight className="h-3 w-3 text-muted" />
          <span
            className="h-6 w-6 rounded-lg border border-white/15"
            style={{ background: color }}
            title={`新色 ${color}`}
          />
        </div>
        <button
          type="button"
          onClick={() => setLockAfter((v) => !v)}
          className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-medium transition ${
            lockAfter
              ? "border-accent-bright/50 bg-accent/18 text-accent-bright"
              : "border-line bg-well text-muted hover:text-ink"
          }`}
        >
          <Lock className="h-3 w-3 shrink-0" />
          修改后锁色
        </button>
      </div>

      <button
        type="button"
        onClick={() => onApply(color, lockAfter)}
        className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary text-[12.5px] font-medium text-primary-foreground transition hover:opacity-90"
      >
        <Check className="h-3.5 w-3.5" />
        应用颜色
      </button>
    </div>
  );
}

export function PaletteSwatchMenuPanel({
  hex,
  isPrimary,
  isLocked,
  canAdd,
  canDelete,
  onSetPrimary,
  onEdit,
  onToggleLock,
  onCopy,
  onInsertRight,
  onDelete,
  onClose,
}: {
  hex: string;
  isPrimary: boolean;
  isLocked: boolean;
  canAdd: boolean;
  canDelete: boolean;
  onSetPrimary: () => void;
  onEdit: () => void;
  onToggleLock: () => void;
  onCopy: () => void;
  onInsertRight: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="altera-glass altera-toolbar-enter nodrag nopan absolute top-0 left-[calc(100%+20px)] z-30 w-[216px] rounded-[24px] border-[1.5px] border-node-border bg-node-bg/96 p-2.5 text-xs text-node-ink"
    >
      <div className="mb-2 flex items-center justify-between border-b border-line px-1.5 pb-2">
        <div className="flex items-center gap-2">
          <span
            className="h-5 w-5 rounded-md border border-white/15"
            style={{ background: hex }}
          />
          <span className="font-mono text-[12px] font-medium text-ink">{hex}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭色块菜单"
          className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-0.5">
        <button
          type="button"
          onClick={onSetPrimary}
          className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12px] transition ${
            isPrimary
              ? "bg-accent/18 text-accent-bright"
              : "text-ink-2 hover:bg-fill-hover hover:text-ink"
          }`}
        >
          <Star className="h-3.5 w-3.5 shrink-0" />
          {isPrimary ? "已是主色" : "设为主色"}
        </button>

        <button
          type="button"
          onClick={onEdit}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          <Pencil className="h-3.5 w-3.5 shrink-0" />
          编辑颜色
        </button>

        <button
          type="button"
          onClick={onToggleLock}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          <Lock className="h-3.5 w-3.5 shrink-0" />
          {isLocked ? "取消锁定此色" : "锁定这个颜色"}
        </button>

        <button
          type="button"
          onClick={onCopy}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
        >
          <Copy className="h-3.5 w-3.5 shrink-0" />
          复制色值
        </button>

        {canAdd && (
          <button
            type="button"
            onClick={onInsertRight}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            在右侧添加颜色
          </button>
        )}

        {canDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12px] text-rose-400 transition hover:bg-rose-500/15"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            删除此色
          </button>
        )}
      </div>
    </div>
  );
}

export function PaletteLibraryPanel({
  savedPresets,
  onSelectPreset,
  onClose,
}: {
  savedPresets: PalettePreset[];
  onSelectPreset: (preset: PalettePreset) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"builtin" | "inspire" | "saved">("builtin");
  const [inspireOffset, setInspireOffset] = useState(0);

  const list =
    tab === "builtin"
      ? BUILTIN_PALETTES
      : tab === "inspire"
        ? getInspirationPalettes(inspireOffset, 8)
        : savedPresets;

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="altera-glass altera-toolbar-enter nodrag nopan absolute top-0 left-[calc(100%+20px)] z-30 w-[388px] rounded-[24px] border-[1.5px] border-node-border bg-node-bg/96 p-4 text-xs text-node-ink"
    >
      <div className="mb-3 flex items-center justify-between border-b border-line pb-2.5">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
          <Palette className="h-3.5 w-3.5 text-accent-bright" />
          色板库
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭色板库"
          className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab("builtin")}
            className={`whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[12px] font-medium transition ${
              tab === "builtin"
                ? "bg-accent/18 text-accent-bright"
                : "text-muted hover:bg-fill-hover hover:text-ink"
            }`}
          >
            内置色板
          </button>
          <button
            type="button"
            onClick={() => setTab("inspire")}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[12px] font-medium transition ${
              tab === "inspire"
                ? "bg-accent/18 text-accent-bright"
                : "text-muted hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Sparkles className="h-3 w-3" />
            灵感色库
          </button>
          <button
            type="button"
            onClick={() => setTab("saved")}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[12px] font-medium transition ${
              tab === "saved"
                ? "bg-accent/18 text-accent-bright"
                : "text-muted hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Bookmark className="h-3 w-3" />
            收藏
            {savedPresets.length > 0 && (
              <span className="font-mono text-[10.5px] opacity-80">{savedPresets.length}</span>
            )}
          </button>
        </div>

        {tab === "inspire" && (
          <button
            type="button"
            onClick={() => setInspireOffset((o) => o + 8)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <RefreshCw className="h-3 w-3" />
            换一批
          </button>
        )}
      </div>

      {list.length === 0 ? (
        <div className="grid h-28 place-items-center rounded-xl border border-dashed border-line text-[12px] text-muted">
          暂无收藏色板，点击工具栏书签即可收藏
        </div>
      ) : (
        <div className="nowheel grid max-h-[320px] grid-cols-2 gap-2.5 overflow-y-auto pr-0.5">
          {list.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectPreset(p)}
              className="group/item rounded-xl border border-line bg-well p-2 text-left transition hover:border-line-strong"
            >
              <div className="mb-2 flex h-11 overflow-hidden rounded-lg border border-line">
                {p.colors.map((c, idx) => (
                  <span key={`${c}-${idx}`} className="flex-1" style={{ background: c }} />
                ))}
              </div>
              <div className="flex items-center justify-between px-0.5">
                <span className="truncate text-[12px] font-medium text-ink">{p.name}</span>
                <ArrowUpRight className="h-3 w-3 shrink-0 text-muted transition group-hover/item:text-ink" />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
