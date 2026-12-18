import {
  formatCredits,
  quoteExploreRun,
  taskNames,
  type Capabilities,
  type CloudTask,
  type Quality,
} from "@core/platform.ts";
import { ChevronDown, Circle, CircleCheck, Cloud, Eye } from "lucide-react";
import { useState } from "react";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/index.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { TIER_META } from "./ServicePreferences.tsx";

const samples = [
  { name: "月夜摄影", src: "/website/figma/lunar-night.png" },
  { name: "月表颗粒", src: "/website/figma/lunar-grain.png" },
];

function estimate(service: Capabilities | undefined, quality: Quality, refCount: number) {
  if (!service?.maxTask) return "暂无报价";
  try {
    const quote = quoteExploreRun(
      { ...service, quality, routes: service.catalog[quality] },
      { isVisual: false, count: 3, refCount },
    );
    return quote ? `最多 ${formatCredits(quote.cost)}` : "暂无海报报价";
  } catch (error) {
    return error instanceof Error ? error.message : "暂时无法估算";
  }
}

export function SendPreview({ quality }: { quality: Quality }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button className="mr-auto max-sm:px-2 max-sm:text-xs! sm:w-[158px]">
          <Eye size={15} />
          查看发送确认
        </Button>
      </DialogTrigger>
      <DialogContent size="lg" className="w-[min(94vw,704px)] bg-surface! p-0">
        <DialogHeader className="mb-0 h-[68px] items-center px-4 pb-0 sm:h-[78px] sm:px-[25px]">
          <Cloud size={20} />
          <DialogTitle>确认发送到云端</DialogTitle>
          <span className="rounded-md bg-fill-hover px-2 py-1 text-xs text-ink-2">预览</span>
        </DialogHeader>
        <PreviewBody quality={quality} />
        <DialogFooter className="m-0 border-0 p-4 sm:px-7 sm:pb-7">
          <DialogClose asChild>
            <Button
              variant="primary"
              className="h-[46px] w-full rounded-[10px] text-sm sm:w-[174px]"
            >
              返回生成设置
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewBody({ quality }: { quality: Quality }) {
  const service = useCanvasStore((s) => s.service);
  const [selected, setSelected] = useState(() => samples.map(() => true));
  const count = selected.filter(Boolean).length;
  const routes = service?.catalog[quality] ?? {};
  const tasks = Object.keys(routes) as CloudTask[];

  return (
    <div className="min-h-0 overflow-y-auto overscroll-contain p-4 sm:px-7 sm:pt-7">
      <h3 className="text-[19px] font-medium">3 个方向 &nbsp;/&nbsp; 版式海报</h3>
      <DialogDescription className="mt-3 text-sm leading-6">
        试选示例图，查看预计用量。此预览不会上传图片或消耗积分。
      </DialogDescription>
      <div className="mt-6 grid max-w-[310px] grid-cols-2 gap-3.5">
        {samples.map(({ name, src }, i) => {
          const Icon = selected[i] ? CircleCheck : Circle;
          return (
            <button
              type="button"
              key={name}
              className="relative aspect-[148/112] overflow-hidden rounded-[10px] bg-well"
              aria-pressed={selected[i]}
              onClick={() => setSelected((prev) => prev.map((v, j) => (i === j ? !v : v)))}
            >
              <img src={src} alt={name} className="h-full w-full object-cover" />
              <Icon size={20} className="absolute top-3 right-3 rounded-full bg-canvas text-ink" />
            </button>
          );
        })}
      </div>
      <p className="mt-4 text-[13px] text-ink-2">
        已选 {count} / {samples.length} 张图
      </p>
      <div className="mt-6 flex min-h-[68px] flex-wrap items-center justify-between gap-2 rounded-[14px] border border-line bg-well p-4 text-sm font-medium">
        <span>{TIER_META[quality].name}　·　3 个方向</span>
        <span aria-live="polite" className="tabular-nums sm:text-[19px]">
          {estimate(service, quality, count)}
        </span>
      </div>
      {service && tasks.length > 0 && (
        <details className="group mt-4 text-[13px] text-ink-2">
          <summary className="flex cursor-pointer items-center gap-1 hover:text-ink">
            查看模型与计费明细 <ChevronDown size={14} className="group-open:rotate-180" />
          </summary>
          <ul className="mt-2 divide-y divide-line">
            {tasks.map((task) => {
              const offer = routes[task]!;
              const planning = task === "plan" || task === "vision";
              return (
                <li key={task} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-ink">
                      {taskNames[task]} · {offer.provider}
                    </p>
                    <p className="break-all text-xs">
                      {offer.model}
                      {offer.backup && ` · 备用 ${offer.backup}`}
                    </p>
                  </div>
                  <span className="tabular-nums">
                    {planning && service.agentPlan && quality !== "fast"
                      ? `${offer.units}–${offer.units * 3} 积分/次`
                      : `最多 ${formatCredits(offer.units)}/${planning ? "次" : "张"}`}
                  </span>
                </li>
              );
            })}
          </ul>
          单次上限 {formatCredits(service.maxTask)} · 每日北京时间零点重置 · 失败自动退回
        </details>
      )}
    </div>
  );
}
