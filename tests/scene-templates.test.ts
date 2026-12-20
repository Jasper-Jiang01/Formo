import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import "./source.mjs";
import { buildTemplateWorkspace } from "../src/core/projects.ts";
import { scenePreviewImage, sceneTemplates } from "../src/core/sceneTemplates.ts";
import { connection } from "../src/core/graph.ts";
import { validGraph } from "../src/core/recipe.ts";
import { materialInput } from "../src/core/material.ts";
import { resolveMockupInput } from "../src/core/mockupEngine.ts";
import { contrastRatio } from "../src/features/exploration/colorUtils.ts";

for (const scene of sceneTemplates) {
  test(scene.label + " · 示例原图、三个方向和最终节点完整连通", () => {
    const { nodes, edges } = buildTemplateWorkspace(scene.title, scene.id);
    assert.ok(validGraph(nodes, edges, true));
    for (const [i, { from, to }] of edges.entries()) {
      const link = connection(nodes, edges.slice(0, i), from, to);
      assert.ok(!link.error && !link.replace);
    }
    const outputs = nodes.filter((n) => !edges.some((e) => e.from === n.id));
    assert.equal(outputs.length, 1);
    const end = outputs[0]!;
    const visited = new Set([end.id]);
    for (const id of visited) {
      for (const edge of edges) if (edge.to === id) visited.add(edge.from);
    }
    assert.equal(visited.size, nodes.length);
    const gen = nodes.find((n) => n.kind === "generate")!;
    const directions = gen.directions!;
    assert.equal(gen.status, "ready");
    assert.deepEqual(directions.map((d) => d.label), ["A", "B", "C"]);
    assert.notEqual(directions[0]!.artwork, scene.directions[0].artwork);
    const brief = nodes.find((n) => n.kind === "brief")!;
    const main = nodes.find((n) => n.kind === "asset")!;
    assert.ok(brief.text && main.image && existsSync(new URL("../public-assets" + main.image, import.meta.url)));
    for (const { artwork } of directions) {
      assert.ok(artwork.image && existsSync(new URL("../public-assets" + artwork.image, import.meta.url)));
      assert.ok(existsSync(new URL("../public-assets" + scenePreviewImage(artwork), import.meta.url)));
      if (gen.mode === "visual") {
        assert.equal(artwork.title + artwork.sub + artwork.badge + artwork.cta, "");
        assert.equal(artwork.originalImage, true);
      }
    }
    if (scene.id === "poster-demo") {
      assert.equal(end.kind, "mix");
      assert.equal(end.artwork?.layout, directions[1]!.artwork.layout);
      assert.equal(end.artwork?.bg, directions[0]!.artwork.bg);
      for (const art of [...directions.map((d) => d.artwork), end.artwork!]) {
        assert.ok(contrastRatio(art.fg, art.bg) >= 4.5);
        for (const key of ["title", "sub", "badge", "cta"] as const) {
          assert.equal(art[key], brief.lockedFacts![key]);
        }
      }
    } else {
      assert.equal(new Set(directions.map((d) => d.artwork.image)).size, 3);
      const original = directions[0]!.artwork.image;
      if (scene.id === "icon-color") {
        assert.equal(end.kind, "material");
        assert.equal(materialInput(end, gen)?.image, original);
      } else {
        const edit = nodes.find((n) => n.kind === "edit")!;
        assert.equal(edit.artwork?.image, original);
        assert.equal(edit.editLink?.sourceId, gen.id);
        if (scene.id === "ip-style") {
          assert.equal(end.mockup?.sceneId, "tote_bag");
          assert.equal(resolveMockupInput(edit).visual?.image, original);
        } else assert.equal(end, edit);
      }
    }
  });
}
