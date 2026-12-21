import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowUpRight,
  ChevronDown,
  Copy,
  ImagePlus,
  Frame,
  Images,
  LayoutGrid,
  MoreHorizontal,
  Orbit,
  Dices,
  Pipette,
  Star,
  Trash2,
  SquarePen,
} from "lucide-react";
import { ImageToolButtons } from "./ImageTools.tsx";
import type { AssetPanelMode } from "./AssetPanels.tsx";

export const ASSET_ROLE_OPTIONS = [
  { value: "作为主图", label: "作为主图", tip: "以这张图为主体/底图，在其基础上改风格或重绘" },
  { value: "已有原稿", label: "已有原稿", tip: "在独立副本试色或精修（等同主图）" },
  { value: "Logo", label: "Logo", tip: "保持图形比例与品牌原色" },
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
              ? "border border-line-strong bg-surface-2 text-ink hover:bg-fill-hover"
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
  onCreateCopy,
  onMockup,
  onSwitchRole,
  reference,
  onMaterial,
  onMutation,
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
  onCreateCopy: () => void;
  onMockup: () => void;
  onSwitchRole?: () => void;
  reference: boolean;
  onMaterial: () => void;
  onMutation: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const desktop = useDesktopCanvas();
  return (
    <div className="nodrag nopan flex h-[40px] items-center gap-0.5 whitespace-nowrap rounded-full border border-node-border bg-node-bg/95 px-2.5 text-[12px] font-medium text-node-ink shadow-[0_12px_28px_-6px_rgba(0,0,0,0.55)] backdrop-blur-xl">
      {hasImage && (
        <>
          <ImageToolButtons panel={panel} toggle={onTogglePanel} repaint={onOpenImageEdit} />
          <button
            type="button"
            onClick={() => onTogglePanel("color")}
            title="取色与色板"
            aria-label="取色与色板"
            className={`grid h-8 w-8 place-items-center rounded-[10px] transition ${
              panel === "color"
                ? "bg-white/12 text-ink"
                : "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
            }`}
          >
            <Pipette className="h-4 w-4" />
          </button>

          <button type="button" title="保留当前主图，创建独立编辑副本" aria-label="创建编辑副本"
            onClick={onCreateCopy} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-ink hover:bg-fill-hover">
            <SquarePen size={14} />编辑副本
          </button>

          {desktop && <>
            <button type="button" title="从原图试出三种变化" onClick={onMutation}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-ink-2 hover:bg-fill-hover hover:text-ink">
              <Dices size={15}/>生成变体
            </button>
            <button type="button" title="预览和替换材质" onClick={onMaterial}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-ink-2 hover:bg-fill-hover hover:text-ink">
              <Orbit size={15}/>换材质
            </button>
          </>}
          {isIsolatedMember && (
            <button
              type="button"
              onClick={onStartExplore}
              className="inline-flex h-8 items-center gap-1 rounded-[10px] px-2 text-[12px] text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              单独连接
            </button>
          )}
        </>
      )}

      {isIsolatedMember && (
        <>
          <span className="mx-1 h-3.5 w-px bg-white/15" />
          <button
            type="button"
            onClick={onReturnToGroup}
            className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-ink transition hover:bg-white/[0.08]"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            返回整组
          </button>
        </>
      )}

      {hasImage && !isIsolatedMember && (
        <>
          <span className="mx-1 h-3.5 w-px bg-white/15" />

          <button
            type="button"
            title="收藏到本机"
            aria-label="收藏到本机"
            onClick={onStar}
            className={`grid h-7 w-7 place-items-center rounded-full transition ${
              starred
                ? "text-amber-400 hover:bg-white/[0.08]"
                : "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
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
        className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <ImagePlus className="h-3.5 w-3.5" />
      </button>

      <Popover.Root open={moreOpen} onOpenChange={onMoreOpenChange}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label="更多操作"
            className="grid h-7 w-7 place-items-center rounded-full text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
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
            {desktop && hasImage && <>
              {onSwitchRole && <button type="button" onClick={() => { onMoreOpenChange(false); onSwitchRole(); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-fill-hover">
                <Images size={14}/>{reference ? "设为主图" : "仅作参考"}
              </button>}
              <button type="button" onClick={() => { onMoreOpenChange(false); onMockup(); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-fill-hover">
                <Frame size={14}/>制作样机
              </button>
            </>}
            {!desktop && hasImage && (
              <button type="button" onClick={() => { onMoreOpenChange(false); onMutation(); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover">
                <Dices className="h-3.5 w-3.5 text-accent-bright" />
                灵感突变
              </button>
            )}
            {!desktop && hasImage && (
              <button type="button" onClick={() => { onMoreOpenChange(false); onMaterial(); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fill-hover">
                <Orbit className="h-3.5 w-3.5 text-accent-bright" />
                材质转换
              </button>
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
