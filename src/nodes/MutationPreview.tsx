import { useEffect, useId, useMemo, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { renderArtworkSvg, type ArtworkSpec } from "@core/posterSvg.ts";
import { CONCEPTS, mutationKey, type MutationInput, type MutationSlot } from "@core/mutation.ts";
import { prepareMutation } from "@core/mutationRender.ts";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog.tsx";

export const sample: MutationInput = {
  sourceStamp: "poppy",
  poster: false,
  lockedColors: [],
  label: undefined,
  artwork: {
    mode: "visual",
    layout: "hero",
    ratio: "4:3",
    originalImage: true,
    image: "/website/previews/poppy.jpg",
    title: "",
    sub: "",
    badge: "",
    cta: "",
    bg: "#191918",
    fg: "#ffffff",
    accent: "#e76e31",
    colors: [],
  },
};
export const letters = ["A", "B", "C"];

export function MutationArt({ art, label }: { art: ArtworkSpec; label: string }) {
  const scope = useId();
  const raw =
    art.mode === "visual" &&
    !!art.image &&
    !!(art.nativeSize || art.originalImage || art.isAiGeneratedImage);
  const svg = useMemo(
    () => (raw ? undefined : renderArtworkSvg(art, null, scope)),
    [art, scope, raw],
  );
  if (raw)
    return (
      <img
        alt={label}
        draggable={false}
        className="block size-full object-contain"
        src={art.image}
      />
    );
  return (
    <span
      className="mutation-art block size-full"
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: svg! }}
    />
  );
}

type PreviewState = { key: string; keys?: string[]; art?: ArtworkSpec[]; error?: string };
export function useMutationPreviews(
  input: MutationInput | undefined,
  slots: MutationSlot[],
  side = 480,
) {
  const keys = useMemo(
    () => slots.map((slot) => input?.sourceStamp + "/" + mutationKey(slot) + "/" + side),
    [input?.sourceStamp, slots, side],
  );
  const key = keys.join("-");
  const [state, setState] = useState<PreviewState>();
  useEffect(() => {
    if (!input) {
      setState(undefined);
      return;
    }
    if (state?.key === key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const render = await prepareMutation(input, side, controller.signal);
        const art = slots.map(
          (slot, i) => (state?.keys?.[i] === keys[i] && state?.art?.[i]) || render(slot),
        );
        if (!controller.signal.aborted) setState({ key, keys, art });
      } catch (e) {
        if (!controller.signal.aborted)
          setState({ key, error: (e as Error).message || "预览失败，请更换图片" });
      }
    }, 45);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, keys, input, side, slots, state]);
  if (!input || state?.key === key) return input ? state : undefined;
  // Keep unchanged tiles on screen while rendering their neighbours.
  return {
    art: keys.map((k, i) => (state?.keys?.[i] === k ? state.art?.[i] : undefined)),
    error: undefined,
  };
}

export function MutationCompare({
  input,
  slots,
  chosen,
  onChoose,
  result,
  close,
}: {
  input: MutationInput;
  slots: MutationSlot[];
  chosen: number;
  onChoose: (n: number) => void;
  result?: { art: ArtworkSpec; name: string };
  close: () => void;
}) {
  const pick = slots[chosen]!;
  const solo = useMemo(() => [pick], [pick]);
  const preview = useMutationPreviews(result ? undefined : input, solo, 1200);
  const art = result?.art ?? preview?.art?.[0];
  const label = result?.name ?? CONCEPTS[pick.theme]!.name;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        size="xl"
        className="nodrag nopan nowheel text-ink"
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <DialogTitle>
          {result ? "已采用" : "突变预览"} · {label}
        </DialogTitle>
        <DialogDescription className="mt-1 text-xs text-muted">
          {result ? "当前采用的版本已连接到输出端口。" : "左侧是原稿，切换方向查看右侧的本机预览。"}
        </DialogDescription>
        <div className="mt-4 grid min-h-0 grid-cols-2 gap-3">
          {[input.artwork, art].map((a, i) => (
            <div
              key={i}
              className="relative grid h-[min(55dvh,550px)] min-h-0 grid-rows-[1fr] place-items-center overflow-hidden rounded-xl bg-well"
            >
              {a ? (
                <MutationArt art={a} label={i ? label : "原稿"} />
              ) : preview?.error ? (
                <span className="text-xs">{preview.error}</span>
              ) : (
                <LoaderCircle className="animate-spin" />
              )}
              <span className="absolute left-2 top-2 rounded-md bg-surface/90 px-2 py-1 text-[11px]">
                {i ? (result ? "已采用" : letters[chosen]) : "原稿"}
              </span>
            </div>
          ))}
        </div>
        {!result && (
          <div className="mt-4 flex justify-center gap-1.5">
            {slots.map((slot, i) => (
              <button
                key={i}
                aria-pressed={chosen === i}
                className="rounded-lg px-3 py-2 text-xs text-ink-2 hover:bg-fill-hover aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                onClick={() => onChoose(i)}
              >
                {letters[i]} · {CONCEPTS[slot.theme]!.name}
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
