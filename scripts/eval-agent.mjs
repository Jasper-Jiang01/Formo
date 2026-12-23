import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { inspectDirection, planBrief } from "../src/core/agentAssist.ts";

const suite = JSON.parse(readFileSync(new URL("../evals/agent-cases.json", import.meta.url), "utf8"));
const results = [];
for (const [id, text, mode, needsAsset, scope] of suite.briefs) {
  const brief = { id: 1, kind: "brief", text };
  const gen = { id: 2, kind: "generate" };
  const actual = planBrief(brief, gen, [brief]);
  const expected = { mode, needsAsset, ...(scope ? { scope } : {}) };
  const ok = Object.entries(expected).every(([key, value]) => actual[key] === value);
  results.push({ id, text, expected, actual, ok });
}
for (const [id, text, patch, locks, expected] of suite.reviews) {
  const artwork = { mode: "poster", title: "海边来信", sub: "4 月 1 日", cta: "立即报名", badge: "",
    bg: "#ffffff", fg: "#111111", accent: "#448855", colors: [], ...patch };
  const { issues } = inspectDirection({ artwork, locks });
  const ok = expected.length === issues.length && expected.every(phrase => issues.some(i => i.includes(phrase)));
  results.push({ id, text, expected, actual: issues, ok });
}
if (new Set(results.map(r => r.id)).size !== results.length || !results.length) throw new Error("评测集为空或编号重复");
const failures = results.filter(r => !r.ok);
mkdirSync("eval-out/agent", { recursive: true });
writeFileSync("eval-out/agent/results.json", JSON.stringify({ version: suite.version, results }, null, 2));
console.log("需求规划与作品自检", results.length - failures.length, "/", results.length, "→ eval-out/agent/results.json");
for (const row of failures) console.error(row.id, row.text, row.expected, row.actual);
if (failures.length) process.exitCode = 1;
