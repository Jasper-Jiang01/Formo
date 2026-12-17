#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  imageInstruction,
  inferScope,
  isPageRedesignRequest,
  isPageStructureChangeRequest,
  requestedColor,
} from "../src/core/imageTask.ts";
import { compileDesignIR } from "../src/core/designIr.ts";
import { buildMixGenerationSpec, collectMixCandidates } from "../src/core/mixEngine.ts";
import { SWATCH_SCOPE } from "../src/core/paletteSwatch.ts";
import {
  adaptChatPayload,
  adaptImagePayload,
  buildOpenRouterImagePayload,
} from "../src/core/ai/providerAdapters.ts";
import { createDesignTools } from "../server/harness/tools.ts";
import { buildThreeDirectionSpecs, compileVisualSpecPrompt } from "../src/core/visualSpec.ts";
import { pickBestQaCandidate, shouldRetryImageQa } from "../src/core/ai/imageQaGate.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const suitePath = path.resolve(__dirname, "../evals/golden-cases.json");
const suite = JSON.parse(readFileSync(suitePath, "utf8"));

async function runCase(c) {
  const { category, input, expect } = c;
  const failures = [];
  const check = (cond, msg) => {
    if (!cond) failures.push(msg);
  };

  if (category === "intent") {
    const scope = inferScope(input.text);
    const redesign = isPageRedesignRequest(input.text);
    const structure = isPageStructureChangeRequest(input.text);
    const color = requestedColor(input.text);
    if (expect.scope !== undefined) check(scope === expect.scope, `scope=${scope}, expected ${expect.scope}`);
    if (expect.isPageRedesign !== undefined)
      check(redesign === expect.isPageRedesign, `isPageRedesign=${redesign}, expected ${expect.isPageRedesign}`);
    if (expect.isStructureChange !== undefined)
      check(structure === expect.isStructureChange, `isStructureChange=${structure}, expected ${expect.isStructureChange}`);
    if (expect.hasRequestedColor !== undefined)
      check(Boolean(color) === expect.hasRequestedColor, `color=${color}, expected present=${expect.hasRequestedColor}`);
    if (expect.requestedColor !== undefined)
      check(color?.toUpperCase() === expect.requestedColor.toUpperCase(), `color=${color}, expected ${expect.requestedColor}`);
  } else if (category === "design_ir") {
    const ir = compileDesignIR(input.upstream, { isVisual: input.isVisual, brief: input.brief });
    if (expect.paletteKind !== undefined)
      check(ir.palette?.sourceKind === expect.paletteKind, `paletteKind=${ir.palette?.sourceKind}, expected ${expect.paletteKind}`);
    if (expect.accent !== undefined)
      check(ir.palette?.accent === expect.accent, `accent=${ir.palette?.accent}, expected ${expect.accent}`);
    if (expect.overrideCount !== undefined)
      check(ir.overrides.length === expect.overrideCount, `overrides=${ir.overrides.length}, expected ${expect.overrideCount}`);
    if (expect.forbidText !== undefined)
      check(ir.copy.forbidText === expect.forbidText, `forbidText=${ir.copy.forbidText}, expected ${expect.forbidText}`);
    if (expect.hasLockedTitle !== undefined)
      check(Boolean(ir.copy.lockedFacts?.title) === expect.hasLockedTitle, `hasLockedTitle mismatch`);
    if (expect.moodCount !== undefined)
      check(ir.style.moodTags.length === expect.moodCount, `moodCount=${ir.style.moodTags.length}, expected ${expect.moodCount}`);
    if (expect.strength !== undefined)
      check(ir.style.strength === expect.strength, `strength=${ir.style.strength}, expected ${expect.strength}`);
  } else if (category === "mix_prompt") {
    let prompt = "";
    if (input.mode === "swatch_instruction") {
      prompt = imageInstruction("按色板重调氛围", "both", true, 0, {
        styleRefCount: 1,
        styleRefScopes: [SWATCH_SCOPE],
        paletteName: input.paletteName,
        paletteColors: input.colors,
        multiImageSupported: true,
      });
    } else if (input.mode === "ref_isolation") {
      prompt = imageInstruction("融合参考", "both", true, 0, {
        styleRefCount: 1,
        styleRefScopes: [input.scope],
        multiImageSupported: true,
      });
    } else if (input.mode === "palette_only") {
      prompt = imageInstruction("换色", "both", true, 0, {
        paletteName: input.paletteName,
        paletteColors: input.colors,
      });
    } else {
      const nodes = [
        { id: 1, kind: "asset", x: 0, y: 0, width: 320, name: "主图", image: "data:image/png;base64,AAAA", analyzedRatio: "3:4" },
        { id: 2, kind: "palette", x: 0, y: 300, width: 300, name: input.paletteName, colors: input.colors, lockColor: input.accent },
        { id: 3, kind: "mix", x: 400, y: 0, width: 360, note: input.note },
      ];
      const edges = [{ from: 1, to: 3 }, { from: 2, to: 3 }];
      const candidates = collectMixCandidates(nodes, edges, 3);
      prompt = buildMixGenerationSpec(candidates, undefined, input.note).prompt;
    }
    for (const needle of expect.promptIncludes ?? []) {
      check(prompt.includes(needle), `prompt missing "${needle}"`);
    }
  } else if (category === "adapter") {
    if (input.type === "chat") {
      const res = adaptChatPayload(input.baseUrl, input.body);
      if (expect.thinkingDisabled)
        check(res.body.thinking?.type === "disabled", `expected thinking.type=disabled`);
      if (expect.enableThinkingFalse)
        check(res.body.enable_thinking === false, `expected enable_thinking=false`);
    } else if (input.type === "image") {
      const res = adaptImagePayload(input.baseUrl, input.model, input.body);
      if (expect.hasSize !== undefined) check(Boolean(res.body.size) === expect.hasSize, `hasSize mismatch`);
      if (expect.hasImageSize !== undefined)
        check(Boolean(res.body.image_size) === expect.hasImageSize, `hasImageSize mismatch`);
    } else if (input.type === "openrouter_image") {
      const res = buildOpenRouterImagePayload(input.model, input.prompt, input.images, input.imageSize);
      check(res.image_config?.aspect_ratio === expect.aspectRatio, `aspect_ratio=${res.image_config?.aspect_ratio}`);
      const parts = res.messages?.[0]?.content;
      check(Array.isArray(parts) && parts.length === expect.contentParts, `contentParts=${parts?.length}`);
    }
  } else if (category === "harness") {
    let committed;
    const tools = createDesignTools({
      mode: input.mode,
      lockedFacts: input.lockedFacts ?? [],
      allowedLayouts: input.allowedLayouts,
      paletteColors: input.paletteColors,
      paletteOverride: input.paletteOverride,
      onCommit: (plan) => {
        committed = plan;
      },
    });
    const commitTool = tools.find((t) => t.name === "commit_design_plan");
    await commitTool.execute("golden_eval", {
      summary: "golden",
      directions: input.directions,
    });
    const first = committed?.directions?.[0];
    if (expect.count !== undefined)
      check(committed?.directions?.length === expect.count, `count=${committed?.directions?.length}`);
    if (expect.forbidTitle) check(first?.title === undefined, `title leaked: ${first?.title}`);
    if (expect.forbidCta) check(first?.cta === undefined, `cta leaked: ${first?.cta}`);
    if (expect.layout !== undefined)
      check(first?.layout === expect.layout, `layout=${first?.layout}, expected ${expect.layout}`);
    if (expect.firstColor !== undefined)
      check(first?.palette?.[0] === expect.firstColor, `firstColor=${first?.palette?.[0]}`);
    if (expect.secondColor !== undefined)
      check(first?.palette?.[1] === expect.secondColor, `secondColor=${first?.palette?.[1]}`);
  } else if (category === "visual_spec") {
    const specs = buildThreeDirectionSpecs(input);
    const compiled = specs.map((s) => compileVisualSpecPrompt(s));
    const unique = new Set(compiled.map((x) => x.prompt));
    if (expect.domain !== undefined)
      check(specs[0]?.locks.domain === expect.domain, `domain=${specs[0]?.locks.domain}, expected ${expect.domain}`);
    if (expect.uniqueCount !== undefined)
      check(unique.size === expect.uniqueCount, `uniqueCount=${unique.size}, expected ${expect.uniqueCount}`);
    for (const needle of expect.promptIncludes ?? []) {
      check(compiled[0]?.prompt.includes(needle), `prompt missing "${needle}"`);
    }
    for (const needle of expect.negativeIncludes ?? []) {
      check(compiled[0]?.negativePrompt.includes(needle), `negativePrompt missing "${needle}"`);
    }
  } else if (category === "qa_gate") {
    const retry = shouldRetryImageQa(input.first);
    const winner = pickBestQaCandidate([
      { item: 0, qa: input.first },
      { item: 1, qa: input.second },
    ]);
    if (expect.shouldRetryFirst !== undefined)
      check(retry === expect.shouldRetryFirst, `shouldRetry=${retry}, expected ${expect.shouldRetryFirst}`);
    if (expect.winnerIndex !== undefined)
      check(winner.item === expect.winnerIndex, `winnerIndex=${winner.item}, expected ${expect.winnerIndex}`);
  }

  return { id: c.id, category, name: c.name, ok: failures.length === 0, failures };
}

const results = await Promise.all(suite.cases.map(runCase));
const byCat = new Map();
for (const r of results) {
  const stat = byCat.get(r.category) ?? { pass: 0, total: 0 };
  stat.total += 1;
  if (r.ok) stat.pass += 1;
  byCat.set(r.category, stat);
}

console.log(`\nAltera Golden Eval Suite (v${suite.version})`);
console.log("─".repeat(52));
for (const [cat, stat] of byCat) {
  const pct = Math.round((stat.pass / stat.total) * 100);
  console.log(`  ${cat.padEnd(14)} ${String(stat.pass).padStart(2)} / ${String(stat.total).padEnd(2)}  (${pct}%)`);
}
const passed = results.filter((r) => r.ok).length;
console.log("─".repeat(52));
console.log(`  TOTAL          ${passed} / ${results.length}  (${Math.round((passed / results.length) * 100)}%)\n`);

const failed = results.filter((r) => !r.ok);
if (failed.length) {
  for (const f of failed) {
    console.error(`✖ [${f.id}] ${f.name}: ${f.failures.join("; ")}`);
  }
  process.exit(1);
}
