import { useState } from "react";
import { directionLabel } from "../core/explorationSettings.ts";
import { BORROW_DIMENSION_META, type ArtworkSpec } from "../core/types.ts";
import { renderArtworkSvg } from "../core/posterSvg.ts";
import type { ShareRecipe } from "../core/shareContract.ts";
import { variantNames } from "../features/exploration/posterLayouts.ts";

const layouts = { hero: "大图沉浸", ticket: "票面分区", grid: "模块网格", split: "杂志分栏" };

const typography = { balanced: "均衡排版", display: "突出标题", compact: "紧凑排版" };
const textures = { dots: "点阵", linen: "织物", lines: "线条", mesh: "网格" };

function Colors({ colors }: { colors: string[] }) {
  return <span className="inline-flex overflow-hidden rounded-md">
    {colors.map((color, i) => <span key={i} className="h-4 w-5" title={color}
      style={{ backgroundColor: color }} />)}
  </span>;
}

export function Comparison({ recipe, artworks, downloadable = false }: {
  recipe: ShareRecipe; artworks: ArtworkSpec[]; downloadable?: boolean;
}) {
  const [error, setError] = useState("");
  async function download(art: ArtworkSpec, index: number, png: boolean) {
    setError("");
    try {
      const { exportArtworkAsSvg, exportArtworkAsPng } = await import("../core/exportImage.ts");
      await (png ? exportArtworkAsPng : exportArtworkAsSvg)(art, "Formo-" + directionLabel(index));
    } catch { setError("未能导出，请重试或选择其他格式"); }
  }
  return <>
    {recipe.references.length > 0 && (
      <section className="mb-5 flex flex-wrap gap-2" aria-label="参考拆解">
        {recipe.references.map((ref, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs">
            <span className="text-muted">参考 {i + 1}</span>
            {ref.dimensions.map((key) => BORROW_DIMENSION_META[key].short).join(" · ")}
            <Colors colors={ref.colors} />
            <span className="text-ink-2">{[...ref.layouts, ...ref.moods].join(" · ")}</span>
          </div>
        ))}
      </section>
    )}
    <div className="grid gap-4" style={{
      gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,190px),1fr))",
    }}>
      {artworks.map((art, i) => (
        <figure key={i} className="flex flex-col rounded-[20px] border border-line bg-surface p-4">
          <div className="grid flex-1 place-items-center overflow-hidden rounded-xl bg-well">
            <img className="max-h-[45vh] w-full object-contain" alt={"方向 " + directionLabel(i) + " · " + art.title}
              src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(renderArtworkSvg(art))} />
          </div>
          <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <strong>{directionLabel(i)}　{layouts[art.layout]}</strong>
            <Colors colors={art.colors.length ? art.colors : [art.bg, art.fg, art.accent]} />
            <span className="w-full text-muted">{variantNames[art.layoutVariant ?? "classic"]} · {art.ratio}</span>
            <span className="w-full text-ink-2">
              {typography[art.typography ?? "balanced"]} · {art.texture ? textures[art.texture] + "纹理" : "无纹理"}
            </span>
          </figcaption>
          {downloadable && <div className="mt-3 flex gap-2">
            {["PNG", "SVG"].map((format) => <button key={format} type="button"
              className="flex-1 rounded-lg border border-line py-2 text-xs text-ink-2 hover:bg-fill-hover"
              onClick={() => void download(art, i, format === "PNG")}>下载 {format}</button>)}
          </div>}
        </figure>
      ))}
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-ink">{error}</p>}
  </>;
}
