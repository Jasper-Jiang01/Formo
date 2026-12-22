import { memo } from "react";
import { scenePreviewImage, type sceneTemplates } from "@core/sceneTemplates.ts";

type Scene = (typeof sceneTemplates)[number];

export const ScenePreview = memo(function ScenePreview({
  scene, compact = false,
}: { scene: Scene; compact?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={compact
        ? "relative aspect-square w-[34%] max-w-[84px] shrink-0 overflow-hidden rounded-[10px]"
        : "flex aspect-[3/1] w-full items-center justify-center gap-1 overflow-hidden rounded-xl bg-well"}
    >
      {scene.directions.slice(0, compact ? 1 : 3).map(({ label, artwork }) => {
        const src = scenePreviewImage(artwork);
        return (
          <img
            key={label}
            src={src}
            alt=""
            decoding="async"
            className={compact
              ? "size-full object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-105"
              : "h-full min-w-0 flex-1 object-cover"}
          />
        );
      })}
    </span>
  );
});
