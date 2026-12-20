import { test } from "node:test";
import assert from "node:assert/strict";
import "./source.mjs";
import {
  CONCEPTS,
  mutationInput,
  mutationKey,
  mutationPrompt,
  mutationSource,
  mutationState,
  mutatePoster,
  rerollMutation,
  syncMutationInputs,
} from "../src/core/mutation.ts";
import { mutatePixels, visualMutation } from "../src/core/mutationRender.ts";
import { createInitialGraph } from "../src/core/initialGraph.ts";
import { contrastRatio } from "../src/features/exploration/colorUtils.ts";
import { connection } from "../src/features/exploration/graph.ts";
import { syncEditInputs } from "../src/core/editInputs.ts";
import { collectMixCandidates, mixPicksForNewSource } from "../src/core/mixEngine.ts";
import {
  buildRecipeFile,
  parseRecipeJson,
  decodeConfiguration,
  validGraph,
} from "../src/core/recipe.ts";
import type { CanvasNode } from "../src/core/types.ts";
import { renderArtworkSvg } from "../src/core/posterSvg.ts";

const { collectUpstreamNodes, sourceImage, inputConflict } = await import(
  "../src/store/graphHelpers.ts"
);
const { collectExploreInputs } = await import("../src/store/explorationPipeline.ts");
const { mutationQuote } = await import("../src/store/mutationActions.ts");

const node = (
  id: number,
  kind: CanvasNode["kind"],
  patch: Partial<CanvasNode> = {},
): CanvasNode => ({ id, kind, x: id * 520, y: 10, width: 480, ...patch });
const src = node(1, "asset", { image: "private-image", name: "private-name" });
const draft = node(2, "mutation", { mutation: mutationState() });
const input = mutationInput(draft, src)!;
const selected = {
  ...draft,
  artwork: visualMutation(input, "private-result", [300, 400], false),
  image: "private-result",
  mutationResult: {
    sourceStamp: input.sourceStamp,
    pick: mutationState().slots[0]!,
    method: "local" as const,
  },
};
const gen = node(3, "generate", { mode: "visual", note: "保留形状" });
const edit = node(4, "edit");
const mix = node(5, "mix");
const unrelated = node(6, "asset", { image: "unrelated" });
const graph = [src, selected, gen, edit, mix, unrelated];
const edges = [
  { from: 1, to: 2 },
  { from: 2, to: 3 },
  { from: 2, to: 4 },
  { from: 2, to: 5 },
];

test("灵感突变 · 编辑卡可使用仍连线的旧方向，切换方向和重新生成均需重新采用", () => {
  const parent = node(6, "generate", {
    mode: "visual",
    status: "ready",
    directions: ["A", "B", "C"].map((label) => ({
      id: "direction-" + label, label, concept: label, rationale: "",
      artwork: { ...input.artwork, image: "image-" + label, isAiGeneratedImage: true },
    })),
  });
  const links = [{ from: parent.id, to: edit.id }, { from: edit.id, to: draft.id }];
  const pending: CanvasNode = { ...parent, stale: true, status: "stale" };
  const card = syncEditInputs([pending, edit], links)[1]!;
  assert.equal(card.stale, true);
  assert.equal(mutationInput(draft, pending), undefined);
  const first = mutationInput(draft, card)!;
  assert.equal(first.poster, false);
  assert.equal(first.artwork, parent.directions![0]!.artwork);
  const adopted = {
    ...selected,
    mutationResult: { ...selected.mutationResult, sourceStamp: first.sourceStamp },
  };
  assert.ok(!syncMutationInputs([card, adopted], links)[1]!.stale);
  const switched = syncEditInputs([pending, {
    ...card, editLink: { ...card.editLink, label: "B" },
  }], links)[1]!;
  assert.equal(mutationInput(draft, switched)!.artwork, parent.directions![1]!.artwork);
  const fresh = syncEditInputs([parent, card], links)[1]!;
  for (const other of [switched, fresh]) {
    assert.notEqual(mutationInput(draft, other)!.sourceStamp, first.sourceStamp);
    assert.equal(syncMutationInputs([other, adopted], links)[1]!.stale, true);
  }
  const unavailable: Partial<CanvasNode>[] = [
    { disabled: true }, { status: "running" }, { status: "error" },
    { directions: parent.directions!.slice(1) },
    { directions: [{ ...parent.directions![0]!, error: "失败" }] },
  ];
  for (const patch of unavailable) {
    const blocked = syncEditInputs([{ ...pending, ...patch }, card], links)[1]!;
    assert.ok(blocked.artwork);
    assert.equal(mutationInput(draft, blocked), undefined);
  }
  const disconnected = syncEditInputs([pending, card], [links[1]!])[1]!;
  assert.ok(disconnected.artwork);
  assert.equal(mutationInput(draft, disconnected), undefined);
});

test("灵感突变 · 换一组和单换均不覆盖固定版本，取消固定前保留原参数", () => {
  const initial = mutationState();
  const pinned = { ...initial.slots[0]!, pinned: true };
  const next = mutationState({
    ...initial,
    level: 2,
    axes: 2,
    slots: [pinned, ...initial.slots.slice(1)],
  });
  assert.deepEqual(next.slots[0], pinned);
  assert.equal(next.slots[1]?.level, 2);
  assert.equal(next.slots[2]?.axes, 2);
  assert.equal(rerollMutation(next, 0), next);
  const single = rerollMutation(next, 1);
  assert.equal(single.slots[2], next.slots[2]);
  assert.notEqual(single.slots[1]?.theme, next.slots[1]?.theme);
  let state = single;
  for (let i = 0; i < 45; i++) {
    const prior = state;
    state = rerollMutation(state);
    assert.equal(state.slots[0], prior.slots[0]);
    assert.notEqual(state.slots[1]?.theme, prior.slots[1]?.theme);
    assert.notEqual(state.slots[2]?.theme, prior.slots[2]?.theme);
    assert.equal(new Set(state.slots.map((s) => s.theme)).size, 3);
    assert.ok(state.slots.every((s) => CONCEPTS[s.theme]));
  }
  const all = { ...state, slots: state.slots.map((s) => ({ ...s, pinned: true })) };
  assert.equal(rerollMutation(all), all);
  assert.deepEqual(mutationState({ level: 99, axes: 0 }), initial);
});

test("灵感突变 · 连续换四组可看到所有主题，只变构图也有不同的海报排版", () => {
  const source = createInitialGraph().nodes.find((n) => n.kind === "generate")!;
  const poster = mutationInput(draft, source)!;
  for (const level of [0, 1, 2]) {
    let state = mutationState({ axes: 2, level });
    const seen = new Set<number>();
    const layouts = new Set<string>();
    for (let round = 0; round < 4; round++) {
      for (const slot of state.slots) {
        seen.add(slot.theme);
        const art = mutatePoster(poster, slot);
        layouts.add(art.layout + "/" + art.layoutVariant);
        assert.equal(art.bg, poster.artwork.bg);
      }
      state = rerollMutation(state);
    }
    assert.equal(seen.size, CONCEPTS.length);
    assert.equal(layouts.size, CONCEPTS.length);
  }
});

test("灵感突变 · 本机像素可复现，关闭构图保留透明轮廓，三个方向各自有差异", () => {
  const image = Uint8ClampedArray.from({ length: 32 * 32 * 4 }, (_, i) =>
    i % 4 === 3 ? (i % 13 === 0 ? 0 : 155) : i % 237,
  );
  const before = image.slice();
  for (const axes of [1, 2, 4, 7]) {
    const variants = mutationState({ axes }).slots.map((slot) => {
      const res = mutatePixels(image, 32, 32, slot);
      assert.deepEqual(res, mutatePixels(image, 32, 32, slot));
      if (!(axes & 2)) for (let i = 3; i < image.length; i += 4) assert.equal(res[i], image[i]);
      return res.join();
    });
    assert.equal(new Set(variants).size, 3);
  }
  assert.deepEqual(image, before);
  assert.doesNotMatch(renderArtworkSvg(selected.artwork, null), /<text|立即报名|NO\. 07/);
});

test("灵感突变 · 选中海报按标签跟随，锁色、文案与对比度在全部预设中均受保护", () => {
  const source = createInitialGraph().nodes.find((n) => n.kind === "generate")!;
  const dir = source.directions![1]!;
  const locked = { ...dir, locks: { lockColor: dir.artwork.accent } };
  const choice = { ...draft, upstreamDirectionLabel: dir.label };
  const poster = mutationInput(choice, {
    ...source,
    directions: [locked, source.directions![0]!],
  })!;
  assert.equal(poster.artwork, dir.artwork);
  assert.equal(
    mutationInput(choice, { ...source, directions: [source.directions![0]!] }),
    undefined,
  );
  const before = structuredClone(poster.artwork);
  for (const level of [0, 1, 2])
    for (const theme of CONCEPTS.keys()) {
      const art = mutatePoster(poster, { theme, level, pinned: false, axes: 7 });
      for (const key of ["title", "sub", "badge", "cta", "ratio", "accent"] as const)
        assert.equal(art[key], before[key]);
      assert.ok(
        contrastRatio(art.layerColors?.title || art.fg, art.layerColors?.bg || art.bg) >= 4.5,
      );
      assert.ok(contrastRatio(art.fg, art.bg) >= 4.5);
    }
  const unchanged = mutatePoster(poster, { theme: 1, level: 2, pinned: false, axes: 4 });
  assert.equal(unchanged.layout, before.layout);
  assert.equal(unchanged.bg, before.bg);
  assert.deepEqual(poster.artwork, before);
  assert.doesNotMatch(mutationPrompt(poster, mutationState().slots[1]!), /月球漫游|佘山|立即报名/);
});

test("灵感突变 · 反色后保留锁定标题的可读性，原稿冲突时明确提示", () => {
  const source = createInitialGraph().nodes.find((n) => n.kind === "generate")!;
  const base = mutationInput(draft, source)!;
  const artwork = {
    ...base.artwork,
    bg: "#161616",
    fg: "#FFFFFF",
    layerColors: { bg: "#161616", title: "#FFFFFF" },
  };
  const poster = { ...base, artwork, lockedColors: ["#FFFFFF"] };
  const bright = { theme: 1, level: 2, axes: 1, pinned: false };
  const art = mutatePoster(poster, bright);
  assert.equal(art.layerColors?.title, "#FFFFFF");
  assert.equal(art.bg, artwork.bg);
  assert.ok(contrastRatio(art.layerColors!.title!, art.bg) >= 4.5);
  const conflict = { ...artwork, bg: "#FFFFFF", layerColors: { title: "#FFFFFF", bg: "#FFFFFF" } };
  assert.throws(() => mutatePoster({ ...poster, artwork: conflict }, bright), /对比度不足/);
});

test("灵感突变 · 单一有效输入，未采用、断开、暂停或换原稿都不能输出旧像素", () => {
  assert.equal(connection(graph, edges, 6, 2).replace, edges[0]);
  assert.ok(connection(graph, edges, 3, 2).error);
  assert.ok(connection(graph, [], 1, 2, "palette").error);
  assert.equal(mutationSource(graph, edges, 2), src);
  assert.equal(validGraph(graph, [...edges, { from: 6, to: 2 }], true), false);
  assert.equal(validGraph(graph, [{ from: 1, to: 2, dimension: "mood" }]), false);
  assert.equal(mutationInput(draft, { ...src, disabled: true }), undefined);
  assert.equal(mutationInput(draft, { ...src, status: "running" }), undefined);
  const preview = [src, draft, gen];
  assert.match(inputConflict(collectUpstreamNodes(preview, edges, 3))!, /采用/);
  assert.equal(collectExploreInputs(preview, edges, gen, new Set()).ok, false);
  const plan = collectExploreInputs(graph, edges, gen, new Set());
  assert.ok(plan.ok);
  assert.equal(plan.data.main?.image, selected.image);
  assert.doesNotMatch(JSON.stringify(plan.data), /private-image|unrelated/);
  assert.equal(sourceImage(collectUpstreamNodes(graph, edges, 3)), selected.image);
  const linked = syncEditInputs(graph, edges);
  assert.equal(linked[3]?.artwork, selected.artwork);
  assert.equal(collectMixCandidates(graph, edges, 5)[0]?.artwork, selected.artwork);
  assert.equal(mixPicksForNewSource(selected, undefined)?.image, "edit:2");
  const rerolled = graph.map((n) =>
    n.id === 2 ? { ...n, mutation: rerollMutation(n.mutation!) } : n,
  );
  assert.equal(syncMutationInputs(rerolled, edges), rerolled);
  const chain = node(7, "mutation", {
    ...selected,
    id: 7,
    mutationResult: {
      ...selected.mutationResult,
      sourceStamp: mutationInput(draft, selected)!.sourceStamp,
    },
  });
  for (const status of ["running", "error"] as const) {
    assert.equal(
      mutationInput(chain, { ...selected, status })?.sourceStamp,
      chain.mutationResult!.sourceStamp,
    );
  }
  const stale = syncMutationInputs([chain, ...linked.slice(1)], [...edges, { from: 2, to: 7 }]);
  assert.ok(stale[0]?.stale && stale[1]?.stale && stale[2]?.stale);
  assert.equal(syncEditInputs(stale, edges)[3]?.stale, true);
  assert.equal(collectMixCandidates(stale, edges, 5).length, 0);
  assert.equal(collectExploreInputs(stale, edges, gen, new Set()).ok, false);
  const rebound = syncMutationInputs([src, ...stale.slice(1)], edges);
  assert.equal(rebound[1]?.stale, false);
});

test("灵感突变 · 配方仅保留变化项和程度，不带原稿、固定草图或结果", () => {
  const config = mutationState({ axes: 3, level: 2 });
  const recipe = buildRecipeFile(
    "demo",
    [src, { ...selected, mutation: config }],
    edges.slice(0, 1),
  );
  const raw = JSON.stringify(recipe);
  assert.doesNotMatch(raw, /private|sourceStamp|mutationResult|pinned|slots/);
  assert.deepEqual(decodeConfiguration(parseRecipeJson(raw).nodes[1]!).mutation, config);
  recipe.nodes[1]!.mutationAxes = 24;
  assert.throws(() => parseRecipeJson(JSON.stringify(recipe)));
});

test("灵感突变 · 选稿、报价和允许改变的部分绑定到单次确认", () => {
  const cfg = {
    enabled: true,
    provider: "custom" as const,
    baseUrl: "test",
    model: "",
    imageModel: "test",
    apiKey: "",
    rememberKey: false,
    platform: {
      quality: "balanced" as const,
      maxTask: 50,
      routes: { edit: { version: "1", provider: "test", model: "edit", units: 4 } },
    },
  };
  const pick = selected.mutationResult.pick;
  const offer = mutationQuote(cfg, input, pick);
  assert.equal(offer.cost, 4);
  assert.ok(offer.token);
  assert.equal(mutationKey(pick), mutationKey({ ...pick, pinned: true }));
  assert.notEqual(offer.token, mutationQuote(cfg, input, { ...pick, axes: 2 }).token);
  assert.notEqual(offer.token, mutationQuote(cfg, input, { ...pick, theme: 5 }).token);
  cfg.platform.routes.edit.units = 6;
  assert.notEqual(offer.token, mutationQuote(cfg, input, pick).token);
  assert.match(
    mutationPrompt(input, { ...pick, axes: 1 }),
    /Keep composition.*Keep original materials/,
  );
});
