// Build a standalone, offline review sheet. Never embed project content or model credentials.
import { readFileSync, writeFileSync } from "node:fs";
const read = name => JSON.parse(readFileSync(new URL("../evals/" + name, import.meta.url), "utf8"));
const images = read("image-golden-18.json").cases;
const tasks = [
  ...images.map(c => ({ id: c.id, title: c.name, goal: c.stressPoint, text: c.input.subject,
    checks: c.watchOut.join("、"), colors: c.input.paletteColors ?? [], ratio: c.input.aspectRatio })),
  ...read("agent-cases.json").briefs.map(([id, text, mode, source]) => ({
    id, title: text, text, goal: mode === "poster" ? "检查排版层级、标题与必留信息" : "检查视觉主体、构图与风格",
    checks: source ? "两侧使用同一张自有原图，核对主体和未指定区域" : "两侧使用相同尺寸、需求和生成张数",
  })),
];
const view = readFileSync(new URL("../evals/scorecard.html", import.meta.url), "utf8");
writeFileSync("eval-out/agent/index.html", view.replace("/*TASKS*/[]", () => JSON.stringify(tasks).replaceAll("<", "\\u003c")));
console.log("离线盲评表 → eval-out/agent/index.html");
