import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  parseSubscriptionTier,
  SUBSCRIPTION_TIERS,
  tierAllowsQuality,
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
      tier?: { id: string; label: string; allowedQualities: string[] };
      catalog: Record<string, Record<string, { version: string }>>;
    };
    assert.equal(caps.tier?.id, "free");
    assert.deepEqual(caps.tier?.allowedQualities, ["fast"]);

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
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
