import * as Popover from "@radix-ui/react-popover";
import {
  ArrowUpRight,
  ChevronDown,
  Copy,
  Crop,
  ImagePlus,
  LayoutGrid,
  MoreHorizontal,
  Pipette,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Wand2,
} from "lucide-react";
import type { AssetPanelMode } from "./AssetPanels.tsx";

export const ASSET_ROLE_OPTIONS = [
  { value: "只作参考", label: "参考风格", tip: "只借用配色、构图、质感等风格，不把原图主体画进成稿" },
  { value: "作为主图", label: "作为主图", tip: "以这张图为主体/底图，在其基础上改风格或重绘" },
  { value: "Logo", label: "Logo", tip: "保持图形比例与品牌原色" },
  { value: "已有原稿", label: "已有原稿", tip: "在独立副本试色或精修（等同主图）" },
] as const;

export function AssetRoleMenu({
  roleValue,
  open,
  onOpenChange,
  onSelectRole,
}: {
  roleValue?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectRole: (value: string, label: string) => void;
}) {
  const roleOption =
    ASSET_ROLE_OPTIONS.find((r) => r.value === roleValue) || ASSET_ROLE_OPTIONS[0];

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          className={`nodrag nopan inline-flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[11px] font-medium transition ${
            roleOption.value === "作为主图" || roleOption.value === "已有原稿"
              ? "border border-amber-400/40 bg-amber-500/15 text-amber-200 hover:border-amber-300/65"
              : "text-ink-2 hover:bg-fill-hover hover:text-ink"
          }`}
        >
          <span>{roleOption.label}</span>
          <ChevronDown className="h-3 w-3 opacity-75" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          align="end"
          className="altera-glass z-50 w-52 rounded-xl border border-line p-1 text-xs text-ink"
        >
          {ASSET_ROLE_OPTIONS.map((opt) => {
            const active = roleOption.value === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onSelectRole(opt.value, opt.label);
                }}
                className={`block w-full rounded-lg px-2.5 py-1.5 text-left transition ${
                  active ? "bg-accent/18 text-accent-bright" : "hover:bg-fill-hover"
                }`}
              >
                <div className="text-[12px] font-medium">{opt.label}</div>
                <div className="text-[10.5px] text-muted">{opt.tip}</div>
              </button>
            );
          })}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function AssetToolbar({
  hasImage,
  panel,
  isIsolatedMember,
  starred,
  moreOpen,
  onMoreOpenChange,
  onTogglePanel,
  onStartExplore,
  onReturnToGroup,
  onStar,
  onTriggerFilePicker,
  onOpenImageEdit,
  onDecompose,
  onDuplicate,
  onDelete,
}: {
  hasImage: boolean;
  panel: AssetPanelMode;
  isIsolatedMember: boolean;
  starred: boolean;
  moreOpen: boolean;
  onMoreOpenChange: (open: boolean) => void;
  onTogglePanel: (mode: Exclude<AssetPanelMode, null>) => void;
  onStartExplore: () => void;
  onReturnToGroup: () => void;
  onStar: () => void;
  onTriggerFilePicker: () => void;
  onOpenImageEdit: () => void;
  onDecompose: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="altera-glass nodrag nopan flex items-center gap-0.5 whitespace-nowrap rounded-2xl border border-line px-1.5 py-1 text-[12px] font-normal text-ink">
      {hasImage && (
        <>
          <button
            type="button"
            onClick={() => onTogglePanel("analyze")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-xl px-2.5 transition ${
              panel === "analyze"
                ? "border border-accent-bright/45 bg-accent/18 text-accent-bright"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI 分析
          </button>

          <button
            type="button"
            onClick={() => onTogglePanel("adjust")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-xl px-2.5 transition ${
              panel === "adjust"
                ? "border border-accent-bright/45 bg-accent/18 text-accent-bright"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {isIsolatedMember ? "调整图片" : "调整"}
          </button>

          <button
            type="button"
            onClick={() => onTogglePanel("crop")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-xl px-2.5 transition ${
              panel === "crop"
                ? "border border-accent-bright/45 bg-accent/18 text-accent-bright"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Crop className="h-3.5 w-3.5" />
            裁剪
          </button>

          <button
            type="button"
            onClick={() => onTogglePanel("color")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-xl px-2.5 transition ${
              panel === "color"
                ? "border border-accent-bright/45 bg-accent/18 text-accent-bright"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Pipette className="h-3.5 w-3.5" />
            {isIsolatedMember ? "提取色板" : "取色"}
          </button>

          {isIsolatedMember && (
            <button
              type="button"
              onClick={onStartExplore}
              className="inline-flex h-7 items-center gap-1 rounded-xl px-2.5 text-ink-2 transition hover:bg-fill-hover hover:text-ink"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              单独连接
            </button>
          )}
        </>
      )}

      {isIsolatedMember && (
        <>
          <span className="mx-0.5 h-4 w-px bg-line" />
          <button
            type="button"
            onClick={onReturnToGroup}
            className="inline-flex h-7 items-center gap-1.5 rounded-xl bg-fill-selected px-2.5 font-medium text-ink transition hover:bg-fill-hover"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            返回整组
          </button>
        </>
      )}

      {hasImage && !isIsolatedMember && (
        <>
          <span className="mx-1 h-4 w-px bg-line" />

          <button
            type="button"
            title="收藏到本机"
            aria-label="收藏到本机"
            onClick={onStar}
            className={`grid h-7 w-7 place-items-center rounded-xl transition ${
              starred
                ? "text-amber-400 hover:bg-fill-hover"
                : "text-ink-2 hover:bg-fill-hover hover:text-ink"
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${starred ? "fill-amber-400" : ""}`} />
          </button>
        </>
      )}

      <button
        type="button"
        title={hasImage ? "替换图片" : "上传图片"}
        aria-label={hasImage ? "替换图片" : "上传图片"}
        onClick={onTriggerFilePicker}
        className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
      >
        <ImagePlus className="h-3.5 w-3.5" />
      </button>

      <Popover.Root open={moreOpen} onOpenChange={onMoreOpenChange}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label="更多操作"
            className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            sideOffset={8}
            align="end"
            className="altera-glass z-50 w-40 rounded-xl border border-line p-1 text-xs text-ink"
          >
            {hasImage && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onMoreOpenChange(false);
                    onOpenImageEdit();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
                >
                  <Wand2 className="h-3.5 w-3.5 text-accent-bright" />
                  精准修图
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onMoreOpenChange(false);
                    onDecompose();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
                >
                  <Sparkles className="h-3.5 w-3.5 text-muted" />
                  拆解配色与情绪板
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                onMoreOpenChange(false);
                onDuplicate();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover"
            >
              <Copy className="h-3.5 w-3.5 text-muted" />
              复制节点
            </button>
            <button
              type="button"
              onClick={() => {
                onMoreOpenChange(false);
                onDelete();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-rose-400 transition hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除节点
            </button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
