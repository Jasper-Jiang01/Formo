import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import { OidcVerifier } from "../server/auth.ts";
import { Budget } from "../server/budget.ts";
import { MetricsStore } from "../server/metrics.ts";

function b64url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function makeSignedJwt(
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
): string {
  const head = b64url(JSON.stringify(header));
  const payload = b64url(JSON.stringify(claims));
  const sig = sign("RSA-SHA256", Buffer.from(`${head}.${payload}`), privateKey);
  return `${head}.${payload}.${b64url(sig)}`;
}

test("M2.2: Budget persists job results for idempotent reconnect recovery and prunes after 24h", () => {
  const budget = new Budget(":memory:", { ALTERA_DAILY_GUEST_UNITS: "40", ALTERA_WELCOME_CREDITS: "0" });
  try {
    const t0 = Date.parse("2026-12-21T08:00:00Z");
    const rec = {
      id: "11111111-2222-4333-8444-555555555555",
      user: "guest-1",
      task: "generate" as const,
      hash: "sha256-abc",
      units: 10,
      upper: 20,
      model: "img-model",
    };
    budget.reserve(rec, t0);
    const payload = {
      requestId: rec.id,
      items: [{ image: "data:image/png;base64,AAA" }],
      model: "img-model",
      backup: false,
    };
    budget.finish(rec, "ready", 10, 10, "img-model", false, payload);

    // Same user + id + hash returns cached result with zero re-reservation
    const hit = budget.getCachedResult("guest-1", rec.id, "sha256-abc");
    assert.deepEqual(hit, payload);

    // Mismatched hash must NOT return cached result
    assert.equal(budget.getCachedResult("guest-1", rec.id, "sha256-different"), undefined);

    // status() also exposes persisted result for GET /explorations/:id
    const statusRow = budget.status("guest-1", rec.id);
    assert.equal(statusRow?.status, "ready");
    assert.deepEqual(statusRow?.result, payload);

    // After >24h, releaseExpired prunes the heavy result payload while keeping ledger row
    budget.releaseExpired(t0 + 25 * 3600_000);
    assert.equal(budget.getCachedResult("guest-1", rec.id, "sha256-abc"), undefined);
    assert.equal(budget.status("guest-1", rec.id)?.status, "ready");
  } finally {
    budget.close();
  }
});

test("M2.2: Multi-image batch hold survives 11 minutes and recoverInterrupted clears stale running rows", () => {
  const budget = new Budget(":memory:", { ALTERA_DAILY_GUEST_UNITS: "40", ALTERA_WELCOME_CREDITS: "0" });
  try {
    const t0 = Date.parse("2026-12-21T08:00:00Z");
    const rec = {
      id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      user: "guest-2",
      task: "generate" as const,
      hash: "sha256-batch",
      units: 30,
      upper: 60,
      model: "img-model",
    };
    budget.reserve(rec, t0);

    // At 12 minutes (> old 11 min TTL), batch job must STILL be running so completion charges accurately
    budget.releaseExpired(t0 + 12 * 60_000);
    assert.equal(budget.status("guest-2", rec.id)?.status, "running");

    // At 26 minutes (> 25 min TTL), it expires safely
    budget.releaseExpired(t0 + 26 * 60_000);
    assert.equal(budget.status("guest-2", rec.id)?.status, "unknown");

    // Explicit boot recovery clears interrupted running jobs immediately
    const rec2 = { ...rec, id: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee" };
    budget.reserve(rec2, t0 + 27 * 60_000);
    assert.equal(budget.status("guest-2", rec2.id)?.status, "running");
    budget.recoverInterrupted();
    assert.equal(budget.status("guest-2", rec2.id)?.status, "unknown");
  } finally {
    budget.close();
  }
});

test("M2.1: OidcVerifier rate-limits forced JWKS refreshes on unknown kid and exposes verified claim flags", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", use: "sig", alg: "RS256" };
  let jwksFetches = 0;
  const mockFetch: typeof fetch = async () => {
    jwksFetches += 1;
    return new Response(JSON.stringify({ keys: [jwk] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const verifier = new OidcVerifier(
    { issuer: "https://idp.example.com", clientId: "app-1", jwksUri: "https://idp.example.com/jwks" },
    mockFetch,
  );
  const nowSec = Math.floor(Date.now() / 1000);

  // Valid token with unverified email
  const unverifiedJwt = makeSignedJwt(
    { alg: "RS256", kid: "k1", typ: "JWT" },
    {
      sub: "user-1",
      iss: "https://idp.example.com",
      aud: "app-1",
      exp: nowSec + 300,
      email: "spoof@example.com",
      email_verified: false,
    },
    privateKey,
  );
  const verifiedUser = await verifier.verifyBearer(unverifiedJwt, nowSec);
  assert.equal(verifiedUser.sub, "user-1");
  assert.equal(verifiedUser.email, "spoof@example.com");
  assert.equal(verifiedUser.emailVerified, false);
  assert.equal(jwksFetches, 1);

  // Flood with 5 unknown-kid tokens: only 1 forced refresh allowed within cooldown window
  for (let i = 0; i < 5; i++) {
    const rogue = makeSignedJwt(
      { alg: "RS256", kid: `unknown-${i}`, typ: "JWT" },
      { sub: "attacker", iss: "https://idp.example.com", aud: "app-1", exp: nowSec + 300 },
      privateKey,
    );
    await assert.rejects(() => verifier.verifyBearer(rogue, nowSec), /未找到匹配的 JWKS 验签公钥/);
  }
  assert.equal(jwksFetches, 2, "unknown kid flood must be throttled to at most 1 forced refresh");
});

test("M2.1: MetricsStore prunes events older than retention window", () => {
  const store = new MetricsStore(":memory:");
  const now = Date.parse("2026-12-21T08:00:00Z");
  store.record({ sessionId: "old", event: "landing_view", now: now - 45 * 86_400_000 });
  store.record({ sessionId: "recent", event: "landing_view", now });

  const pruned = store.pruneOldEvents(now, 30);
  assert.equal(pruned, 1);
  assert.equal(store.dailySummary(7, now).today.counts.landing_view, 1);
});
