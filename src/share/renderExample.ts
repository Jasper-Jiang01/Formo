import type { ArtworkSpec } from "../core/posterSvg.ts";
import type { ShareRecipe } from "../core/shareContract.ts";

export const sampleCopy = {
  title: "城市漫游计划", sub: "周六 14:00 · 在街角相遇", badge: "开放报名", cta: "加入漫游",
};
export type PosterCopy = typeof sampleCopy;

// Only render a new geometric illustration. No source image or link survives publishing.
function illustration(a: ShareRecipe["directions"][number]) {
  const ink = a.colors[1] ?? a.fg;
  const fill = a.colors[2] ?? a.accent;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 720" width="720" height="720">
    <rect width="720" height="720" fill="${a.bg}"/>
    <circle cx="386" cy="318" r="228" fill="${ink}" opacity=".64"/>
    <path d="M0 455 Q310 250 720 452 V720 H0Z" fill="${fill}"/>
    <circle cx="420" cy="284" r="103" fill="${a.accent}"/>
    <g fill="none" stroke="${a.fg}" opacity=".65" stroke-width="2">
      <ellipse cx="370" cy="336" rx="338" ry="90" transform="rotate(-26 370 336)"/>
      <ellipse cx="370" cy="336" rx="338" ry="105" transform="rotate(-26 370 336)"/>
    </g>
  </svg>`;
  return "data:image/svg+xml;base64," + btoa(svg);
}
export function renderExample(recipe: ShareRecipe, copy: PosterCopy): ArtworkSpec[] {
  if (!copy.title.trim()) throw new Error("请填写标题");
  return recipe.directions.map((a) => ({
    ...a, ...copy, mode: "poster", image: illustration(a),
    layerColors: { ...a.layerColors }, colors: [...a.colors],
  }));
}
