import test from "node:test";
import assert from "node:assert/strict";
import {
  buildImageQaSystemPrompt,
  buildRetryPromptAdjustment,
  pickBestQaCandidate,
  shouldRetryImageQa,
  type ImageQaResult,
} from "../src/core/ai/imageQaGate.ts";
import { buildThreeDirectionSpecs } from "../src/core/visualSpec.ts";

test("shouldRetryImageQa triggers on any hard-fail or aestheticFloor < 3", () => {
  const pass: ImageQaResult = {
    subjectMatch: true,
    noGarbledText: true,
    exposureOk: true,
    domainClean: true,
    aestheticFloor: 3,
    failReason: null,
  };
  assert.equal(shouldRetryImageQa(pass), false);

  assert.equal(shouldRetryImageQa({ ...pass, noGarbledText: false, aestheticFloor: 5 }), true);
  assert.equal(shouldRetryImageQa({ ...pass, aestheticFloor: 2 }), true);
});

test("buildRetryPromptAdjustment injects domain-specific strict guardrails", () => {
  const failedUi: ImageQaResult = {
    subjectMatch: true,
    noGarbledText: false,
    exposureOk: true,
    domainClean: false,
    aestheticFloor: 2,
    failReason: "tilted laptop photo with garbled text",
  };
  const adjusted = buildRetryPromptAdjustment("Base UI prompt", failedUi, "ui_page");
  assert.match(adjusted, /zero letters, zero text/);
  assert.match(adjusted, /flat 2D orthographic UI view only/);
});

test("pickBestQaCandidate prefers more hard checks passed over raw aesthetic score", () => {
  const brokenPretty: ImageQaResult = {
    subjectMatch: true,
    noGarbledText: false,
    exposureOk: true,
    domainClean: true,
    aestheticFloor: 5,
    failReason: "garbled text",
  };
  const cleanSolid: ImageQaResult = {
    subjectMatch: true,
    noGarbledText: true,
    exposureOk: true,
    domainClean: true,
    aestheticFloor: 3,
    failReason: null,
  };
  const winner = pickBestQaCandidate([
    { item: "attempt-1", qa: brokenPretty },
    { item: "attempt-2", qa: cleanSolid },
  ]);
  assert.equal(winner.item, "attempt-2");
});

test("buildImageQaSystemPrompt adapts 4th hard check per domain and lock state", () => {
  const posterSpec = buildThreeDirectionSpecs({ subject: "柠檬气泡水海报", domain: "poster" })[0]!;
  const posterLockedSpec = buildThreeDirectionSpecs({
    subject: "柠檬气泡水海报",
    domain: "poster",
    safeZone: "top_35",
  })[0]!;
  const d3IconSpec = buildThreeDirectionSpecs({ subject: "3D 玻璃图标", domain: "visual_3d" })[0]!;
  const d3SceneSpec = buildThreeDirectionSpecs({ subject: "3D 玻璃波浪空间", domain: "visual_3d" })[0]!;
  const uiSpec = buildThreeDirectionSpecs({ subject: "SaaS Hero UI", domain: "ui_page" })[0]!;

  assert.match(buildImageQaSystemPrompt(posterSpec), /visual breathing room/);
  assert.match(buildImageQaSystemPrompt(posterLockedSpec), /top_35/);
  assert.match(buildImageQaSystemPrompt(d3IconSpec), /locked 3D camera perspective/);
  assert.match(buildImageQaSystemPrompt(d3SceneSpec), /3D materials refined/);
  assert.match(buildImageQaSystemPrompt(uiSpec), /NOT a tilted laptop\/phone desk photo/);
});

test("imageQaGate enforces locked palette compliance when paletteHexes are present", () => {
  const lockedSpec = buildThreeDirectionSpecs({
    subject: "蓝莓气泡水海报",
    domain: "poster",
    paletteColors: ["#6247EF", "#141413"],
  })[0]!;
  const prompt = buildImageQaSystemPrompt(lockedSpec);
  assert.match(prompt, /Locked Palette Hexes: #6247EF, #141413/);
  assert.match(prompt, /paletteMatch \(boolean\)/);

  const drifted: ImageQaResult = {
    subjectMatch: true,
    noGarbledText: true,
    exposureOk: true,
    domainClean: true,
    paletteMatch: false,
    aestheticFloor: 5,
    failReason: "drifted to warm orange",
  };
  assert.equal(shouldRetryImageQa(drifted), true);

  const adjusted = buildRetryPromptAdjustment("Base prompt", drifted, "poster", ["#6247EF", "#141413"]);
  assert.match(adjusted, /#6247EF, #141413/);
  assert.match(adjusted, /zero hue drift/);

  const compliant: ImageQaResult = { ...drifted, paletteMatch: true, aestheticFloor: 3, failReason: null };
  const winner = pickBestQaCandidate([
    { item: "drifted-pretty", qa: drifted },
    { item: "locked-clean", qa: compliant },
  ]);
  assert.equal(winner.item, "locked-clean");
});
