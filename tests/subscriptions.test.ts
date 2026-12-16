import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  calculateAffordableDirections,
  estimateDirectionUnits,
  MAX_DIRECTIONS,
  parseSubscriptionTier,
  SUBSCRIPTION_TIERS,
  tierAllowsDirectionCount,
  tierAllowsQuality,
  tierMaxDirections,
} from "../src/core/subscriptions.ts";
import { createPlatform } from "../server/platform.ts";

test("subscription tier helpers parse tiers and enforce quality permissions", () => {
  assert.equal(parseSubscriptionTier("free"), "free");
  assert.equal(parseSubscriptionTier("PRO"), "pro");
  assert.equal(parseSubscriptionTier("team"), "team");
  assert.equal(parseSubscriptionTier("invalid"), undefined);

  assert.equal(tierAllowsQuality("free", "fast"), true);
  assert.equal(tierAllowsQuality("free", "balanced"), false);
  assert.equal(tierAllowsQuality("free", "high"), false);

  assert.equal(tierAllowsQuality("pro", "fast"), true);
  assert.equal(tierAllowsQuality("pro", "balanced"), true);
  assert.equal(tierAllowsQuality("pro", "high"), true);
  assert.equal(tierAllowsQuality(undefined, "high"), true);

  assert.ok(SUBSCRIPTION_TIERS.pro.monthlyUnits > SUBSCRIPTION_TIERS.free.monthlyUnits);
  assert.equal(tierMaxDirections("free"), 3);
  assert.equal(tierMaxDirections("pro"), MAX_DIRECTIONS);
  assert.equal(tierMaxDirections(undefined), MAX_DIRECTIONS);
  assert.equal(tierAllowsDirectionCount("free", 3), true);
  assert.equal(tierAllowsDirectionCount("free", 4), false);
  assert.equal(tierAllowsDirectionCount("pro", 24), true);
  assert.equal(tierAllowsDirectionCount(undefined, 24), true);

  // 积分预算动态计算：规划 1 点/批（每批<=12），生图 5 点/张
  assert.equal(estimateDirectionUnits(3, 1, 5), 16);
  assert.equal(estimateDirectionUnits(12, 1, 5), 61);
  assert.equal(estimateDirectionUnits(13, 1, 5), 67); // 2 plan batches (2) + 13*5 (65)
  assert.equal(calculateAffordableDirections(40, 1, 5), 7); // 1 + 7*5 = 36 <= 40; 8 -> 41 > 40
  assert.equal(calculateAffordableDirections(61, 1, 5), 12);
  assert.equal(calculateAffordableDirections(66, 1, 5), 12); // 13 needs 67
  assert.equal(calculateAffordableDirections(67, 1, 5), 13);
  assert.equal(calculateAffordableDirections(5, 1, 5), 0);
  assert.equal(calculateAffordableDirections(200, 1, 5, 3), 3); // respects tier cap
});

test("platform enforces ALTERA_DEFAULT_TIER quality gating with 403 and exposes tier metadata", async () => {
  const dbFile = path.join(os.tmpdir(), `altera-tier-test-${Date.now()}.sqlite`);
  const listener = createPlatform(
    {
      ALTERA_PLATFORM_ENABLED: "1",
      ALTERA_DEFAULT_TIER: "free",
      ARK_API_KEY: "test-ark-key",
      OPENAI_API_KEY: "test-openai-key",
    },
    {
      file: dbFile,
      transport: async () =>
        new Response(
          JSON.stringify({
            data: [{ b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    },
  );
  const server = http.createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const origin = `http://127.0.0.1:${port}`;
  try {
    const capRes = await fetch(`${origin}/capabilities`, { headers: { origin } });
    assert.equal(capRes.status, 200);
    const cookie = capRes.headers.get("set-cookie")?.split(";")[0] ?? "";
    const caps = (await capRes.json()) as {
      tier?: { id: string; label: string; allowedQualities: string[]; maxDirections: number };
      catalog: Record<string, Record<string, { version: string }>>;
    };
    assert.equal(caps.tier?.id, "free");
    assert.deepEqual(caps.tier?.allowedQualities, ["fast"]);
    assert.equal(caps.tier?.maxDirections, 3);

    const highOffer = caps.catalog.high?.generate;
    assert.ok(highOffer?.version);

    const blockedRes = await fetch(`${origin}/explorations`, {
      method: "POST",
      headers: {
        origin,
        cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requestId: "11111111-1111-4111-8111-111111111111",
        task: "generate",
        quality: "high",
        version: highOffer.version,
        body: { prompts: ["a minimal poster artwork"] },
      }),
    });
    assert.equal(blockedRes.status, 403);
    const blockedJson = (await blockedRes.json()) as { error?: string };
    assert.match(blockedJson.error ?? "", /免费体验.*高质量/);

    const fastGenOffer = caps.catalog.fast?.generate;
    assert.ok(fastGenOffer?.version);
    const tooManyDirsRes = await fetch(`${origin}/explorations`, {
      method: "POST",
      headers: {
        origin,
        cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requestId: "22222222-2222-4222-8222-222222222222",
        task: "generate",
        quality: "fast",
        version: fastGenOffer.version,
        body: { prompts: ["dir 1", "dir 2", "dir 3", "dir 4"] },
      }),
    });
    assert.equal(tooManyDirsRes.status, 403);
    const tooManyJson = (await tooManyDirsRes.json()) as { error?: string };
    assert.match(tooManyJson.error ?? "", /最多支持 3 个方向/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
