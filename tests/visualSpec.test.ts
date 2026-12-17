import test from "node:test";
import assert from "node:assert/strict";
import {
  buildThreeDirectionSpecs,
  compileVisualSpecPrompt,
  detectVisualDomain,
  resolveNegativePromptForDomain,
} from "../src/core/visualSpec.ts";
import { imageInstruction } from "../src/core/imageTask.ts";

test("detectVisualDomain routes poster, 3D visual, and UI page intents accurately", () => {
  assert.equal(detectVisualDomain("柠檬气泡水活动海报"), "poster");
  assert.equal(detectVisualDomain("3D 磨砂玻璃图标渲染"), "visual_3d");
  assert.equal(detectVisualDomain("SaaS 官网 Hero 首屏 UI 界面"), "ui_page");
  assert.equal(detectVisualDomain("Bento Grid 功能特性页"), "ui_page");
  assert.equal(detectVisualDomain("Isometric 等距微缩设计工作室"), "visual_3d");
});

test("poster VisualSpec defaults to flexible breathing room and locks safe zone only when explicit", () => {
  const freeSpecs = buildThreeDirectionSpecs({
    subject: "chilled lemon sparkling water glass bottle",
    paletteColors: ["#F2FBF7", "#14B89A", "#0E231E"],
  });
  assert.equal(freeSpecs.length, 3);
  assert.equal(freeSpecs[0]!.locks.safeZone, "auto");
  const compiled = freeSpecs.map(compileVisualSpecPrompt);
  assert.equal(new Set(compiled.map((c) => c.prompt)).size, 3);
  assert.doesNotMatch(compiled[0]!.prompt, /top 35%/);
  assert.match(compiled[0]!.prompt, /intentional visual breathing room/);
  assert.match(compiled[0]!.intentBanner, /^锁定：.+｜ 发散：/);

  const lockedSpec = buildThreeDirectionSpecs({
    subject: "chilled lemon sparkling water glass bottle",
    safeZone: "left_40",
  })[0]!;
  assert.match(compileVisualSpecPrompt(lockedSpec).prompt, /left 40%/);
});

test("3D VisualSpec frees camera/backdrop for general 3D scenes and locks only for icons/cutouts", () => {
  const sceneSpec = buildThreeDirectionSpecs({
    subject: "3D 磨砂玻璃波浪主视觉空间",
    paletteColors: ["#F4F6FA", "#3B82F6"],
  })[0]!;
  assert.equal(sceneSpec.locks.domain, "visual_3d");
  assert.equal(sceneSpec.locks.cameraProjection, undefined);
  assert.equal(sceneSpec.locks.backdropIsolation, false);
  const sceneCompiled = compileVisualSpecPrompt(sceneSpec);
  assert.doesNotMatch(sceneCompiled.prompt, /Camera:/);
  assert.doesNotMatch(sceneCompiled.prompt, /isolated on clean uncluttered solid studio background/);
  assert.match(sceneCompiled.prompt, /frosted glass/);

  const iconSpec = buildThreeDirectionSpecs({
    subject: "C4D 粘土软萌 3D 图标",
    paletteColors: ["#FFF7ED", "#FB923C"],
  })[0]!;
  assert.equal(iconSpec.locks.cameraProjection, "front_ortho");
  assert.equal(iconSpec.locks.backdropIsolation, true);
  const iconCompiled = compileVisualSpecPrompt(iconSpec);
  assert.match(iconCompiled.prompt, /front orthographic/);
  assert.match(iconCompiled.prompt, /matte clay/);
  assert.match(iconCompiled.prompt, /isolated on clean uncluttered solid studio background/);
});

test("UI VisualSpec enforces flat 2D view by default and allows device mockups when explicitly requested", () => {
  const flatSpec = buildThreeDirectionSpecs({
    subject: "移动端 App 首页卡片流 UI",
    paletteColors: ["#FAF8F5", "#18181B", "#F97316"],
  })[0]!;
  const flatCompiled = compileVisualSpecPrompt(flatSpec);
  assert.equal(flatSpec.locks.allowDeviceMockup, false);
  assert.match(flatCompiled.prompt, /Strictly flat 2D orthographic UI view/);
  assert.match(flatCompiled.negativePrompt, /angled laptop photo/);

  const mockupSpec = buildThreeDirectionSpecs({
    subject: "移动端 App 首页 UI 斜拍手持样机展示图",
    paletteColors: ["#FAF8F5", "#18181B"],
  })[0]!;
  const mockupCompiled = compileVisualSpecPrompt(mockupSpec);
  assert.equal(mockupSpec.locks.allowDeviceMockup, true);
  assert.doesNotMatch(mockupCompiled.prompt, /Strictly flat 2D orthographic UI view/);
  assert.doesNotMatch(mockupCompiled.negativePrompt, /tilted smartphone mockup/);
});

test("imageInstruction applies flexible breathing room, opt-in 3D locks, and UI mockup pass-through", () => {
  const posterPrompt = imageInstruction("柠檬气泡水玻璃瓶摄影", "both", false, 0);
  assert.match(posterPrompt, /\[BREATHING ROOM\]/);
  assert.doesNotMatch(posterPrompt, /top 35%/);

  const d3ScenePrompt = imageInstruction("3D 磨砂玻璃主视觉", "both", false, 0);
  assert.doesNotMatch(d3ScenePrompt, /\[3D CAMERA LOCK\]/);
  assert.doesNotMatch(d3ScenePrompt, /\[3D BACKDROP\]/);
  assert.match(d3ScenePrompt, /\[3D MATERIAL\]/);

  const d3IconPrompt = imageInstruction("3D 磨砂玻璃图标", "both", false, 0);
  assert.match(d3IconPrompt, /\[3D CAMERA LOCK\]/);
  assert.match(d3IconPrompt, /\[3D BACKDROP\]/);

  const uiPrompt = imageInstruction("保持页面结构不变，把首页风格改成暗黑磨砂玻璃质感", "both", true, 0);
  assert.match(uiPrompt, /\[UI VIEW LOCK\]/);

  const uiMockupPrompt = imageInstruction("把首页 UI 做成斜拍手机样机展示图", "both", true, 0);
  assert.doesNotMatch(uiMockupPrompt, /\[UI VIEW LOCK\]/);
});

test("domain detection avoids English substring false positives (liquid/fruit/iconic/2D icon)", () => {
  assert.equal(detectVisualDomain("fresh fruit juice in liquid turquoise glass bottle"), "poster");
  assert.equal(detectVisualDomain("iconic minimalist perfume bottle on stone"), "poster");
  assert.equal(detectVisualDomain("把图标主体改成松林绿，保持背景不变"), "poster");
  assert.equal(detectVisualDomain("3D 磨砂玻璃图标"), "visual_3d");
  assert.equal(detectVisualDomain("SaaS landing page UI hero"), "ui_page");

  const mockupNeg = resolveNegativePromptForDomain("ui_page", {
    forbidText: false,
    allowDeviceMockup: true,
  });
  assert.doesNotMatch(mockupNeg, /laptop|smartphone/i);

  const flatNeg = resolveNegativePromptForDomain("ui_page", {
    forbidText: false,
    allowDeviceMockup: false,
  });
  assert.match(flatNeg, /angled laptop photo/);
});
