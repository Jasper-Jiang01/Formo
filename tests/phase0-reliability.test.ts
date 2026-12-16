import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import "./source.mjs";
import { classifyError, formatGenerationFailure, humanizeError } from "../src/core/userErrors.ts";
import { MetricsStore } from "../server/metrics.ts";

test("0.3 humanizeError and formatGenerationFailure hide internal jargon and include 3 elements", () => {
  const err1 = formatGenerationFailure(
    new TypeError("crypto.randomUUID is not a function"),
    { isCloud: true },
  );
  assert.equal(err1.category, "client");
  assert.ok(!/crypto|randomUUID|TypeError/i.test(err1.message));
  assert.match(err1.message, /未扣积分/);
  assert.match(err1.message, /重试/);

  const err2 = formatGenerationFailure(
    "Authing OIDC 环境变量待配置 VITE_AUTHING_ISSUER",
    { isCloud: true },
  );
  assert.equal(err2.category, "auth");
  assert.ok(!/Authing|OIDC|VITE_/i.test(err2.message));

  const err3 = humanizeError("Failed to fetch");
  assert.equal(classifyError("Failed to fetch"), "network");
  assert.ok(!/fetch/i.test(err3));
});

test("0.4 template layouts have non-overlapping nodes and fit cleanly in 1366x768 & 1920x1080", async () => {
  const { buildTemplateWorkspace } = await import("../src/core/projects.ts");
  const { computeSafeFitViewport } = await import("../src/store/graphHelpers.ts");
  const templates = ["poster-demo", "ecommerce-scene", "ip-style", "icon-color"] as const;
  for (const tpl of templates) {
    const ws = buildTemplateWorkspace("测试项目", tpl);
    // Check pairwise bounding boxes do not overlap
    for (let i = 0; i < ws.nodes.length; i++) {
      for (let j = i + 1; j < ws.nodes.length; j++) {
        const a = ws.nodes[i]!;
        const b = ws.nodes[j]!;
        const aH = a.kind === "asset" ? 400 : a.kind === "palette" ? 200 : 280;
        const bH = b.kind === "asset" ? 400 : b.kind === "palette" ? 200 : 280;
        const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
        const overlapY = a.y < b.y + bH && a.y + aH > b.y;
        assert.equal(
          overlapX && overlapY,
          false,
          `Template ${tpl} has overlapping nodes ${a.id} and ${b.id}`,
        );
      }
    }

    for (const [vw, vh] of [
      [1366, 768],
      [1920, 1080],
    ] as const) {
      const vp = computeSafeFitViewport(ws.nodes, vw, vh);
      assert.ok(vp, `fitView should return viewport for ${tpl} at ${vw}x${vh}`);
      assert.ok(vp.zoom >= 0.25 && vp.zoom <= 0.95);
    }
  }
});

test("0.6 MetricsStore records events and computes daily 3 core metrics", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "altera-metrics-"));
  try {
    const store = new MetricsStore(path.join(dir, "metrics.sqlite"));
    const now = Date.now();
    store.record({ sessionId: "s1", event: "landing_view", now });
    store.record({ sessionId: "s1", event: "demo_interact", now });
    store.record({ sessionId: "s1", event: "generate_start", now });
    store.record({ sessionId: "s1", event: "generate_success", now });
    store.record({ sessionId: "s1", event: "mix_start", now });
    store.record({ sessionId: "s1", event: "mix_complete", now });
    store.record({ sessionId: "s1", event: "export_click", now });

    store.record({ sessionId: "s2", event: "landing_view", now });
    store.record({ sessionId: "s2", event: "generate_start", now });
    store.record({ sessionId: "s2", event: "generate_fail", reason: "timeout", now });

    const summary = store.dailySummary(3, now);
    assert.equal(summary.today.counts.landing_view, 2);
    assert.equal(summary.today.counts.generate_success, 1);
    assert.equal(summary.today.counts.generate_fail, 1);
    assert.equal(summary.today.generateSuccessRate, 0.5);
    assert.equal(summary.today.firstMixCompletionRate, 0.5);
    assert.equal(summary.today.exportRate, 1);
    assert.equal(summary.today.failReasons.timeout, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
