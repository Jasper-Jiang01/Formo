import { test } from "node:test";
import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { Readable } from "node:stream";
import { source } from "./source.mjs";

const { buildTemplateWorkspace } = await import(source("core/projects.ts"));
const { buildOidcAuthorizeUrl, isAuthConfigured, startOidcLogin } = await import(
  source("core/auth.ts")
);
const { OidcVerifier } = await import(new URL("../server/auth.ts", import.meta.url));
const { createPlatform } = await import(new URL("../server/platform.ts", import.meta.url));
const { arkOriginalSize, imageDataUrlDimensions } = await import(
  source("core/ai/providerAdapters.ts")
);
const { imageInstruction } = await import(source("core/imageTask.ts"));

function b64url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function signRs256Jwt(privateKey, header, payload) {
  const encodedHeader = b64url(JSON.stringify(header));
  const encodedPayload = b64url(JSON.stringify(payload));
  const signer = createSign("RSA-SHA256");
  signer.update(`${encodedHeader}.${encodedPayload}`);
  signer.end();
  const sig = b64url(signer.sign(privateKey));
  return `${encodedHeader}.${encodedPayload}.${sig}`;
}

function createMockOidcFixture() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "authing-key-1", use: "sig", alg: "RS256" };
  const issuer = "https://altera-demo.authing.cn/oidc";
  const clientId = "app_altera_123";
  const transport = async (url) => {
    const target = String(url);
    if (target === `${issuer}/.well-known/openid-configuration`) {
      return new Response(JSON.stringify({ issuer, jwks_uri: `${issuer}/.well-known/jwks.json` }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (target === `${issuer}/.well-known/jwks.json`) {
      return new Response(JSON.stringify({ keys: [jwk] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("Not Found", { status: 404 });
  };
  return { privateKey, issuer, clientId, transport };
}

test("project templates build valid blank, icon-color, and poster-demo workspaces", () => {
  const blank = buildTemplateWorkspace("空白测试", "blank");
  assert.equal(blank.projectName, "空白测试");
  assert.equal(blank.nodes.length, 2);
  assert.equal(blank.nodes[0]?.kind, "brief");
  assert.equal(blank.nodes[1]?.kind, "generate");

  const icon = buildTemplateWorkspace("图标配色", "icon-color");
  assert.ok(icon.nodes.length >= 3);
  assert.ok(icon.edges.length >= 2);
  const iconAsset = icon.nodes.find((n) => n.kind === "asset");
  assert.equal(iconAsset?.image, "/templates/app-icon.jpg");
  const gen = icon.nodes.find((n) => n.kind === "generate");
  assert.equal(gen?.mode, "visual");
  assert.equal(gen?.visualTarget, "subject");

  const ecommerce = buildTemplateWorkspace("电商主图", "ecommerce-scene");
  assert.equal(ecommerce.nodes.find((n) => n.kind === "asset")?.image, "/demos/studio-front-cool.jpg");
  assert.equal(ecommerce.nodes.find((n) => n.kind === "generate")?.directionCount, 3);
  assert.equal(ecommerce.edges.length, 3);

  const ip = buildTemplateWorkspace("IP 角色", "ip-style");
  assert.equal(ip.nodes.find((n) => n.kind === "asset")?.image, "/templates/ip-character.jpg");
  assert.equal(ip.nodes.find((n) => n.kind === "generate")?.mode, "visual");
  assert.equal(ip.edges.length, 4);

  const demo = buildTemplateWorkspace("海报示例", "poster-demo");
  assert.ok(demo.nodes.length >= 5);
  assert.equal(demo.edges.length, 4);
  for (const graph of [icon, ecommerce, ip, demo]) {
    const from = graph.nodes.find((n) => n.kind === "asset").id;
    const to = graph.nodes.find((n) => n.kind === "generate").id;
    assert.deepEqual(graph.edges.find((e) => e.from === from && e.to === to), { from, to, imageRole: "main" });
  }
  const isLinked = (graph, sourceKind, targetKind) => graph.edges.some((edge) =>
    graph.nodes.some((n) => n.id === edge.from && n.kind === sourceKind) &&
    graph.nodes.some((n) => n.id === edge.to && n.kind === targetKind));
  assert.ok(isLinked(demo, "generate", "mix"));
  assert.ok(isLinked(ip, "edit", "mockup"));
});

test("Authing OIDC auth gracefully reports unconfigured env and builds PKCE URL", async () => {
  assert.equal(isAuthConfigured(), false);
  const res = await startOidcLogin("wechat");
  assert.ok(res.error);
  assert.match(res.error, /暂未开通在线登录/);
  assert.doesNotMatch(res.error, /Authing|OIDC|VITE_/i);

  const url = new URL(
    buildOidcAuthorizeUrl({
      authorizationEndpoint: "https://altera-demo.authing.cn/oidc/auth",
      clientId: "app_123",
      redirectUri: "http://127.0.0.1:5179/",
      scope: "openid profile phone",
      state: "state-abc",
      nonce: "nonce-xyz",
      codeChallenge: "challenge-123",
      channel: "wechat",
      prompt: "login",
    }),
  );
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("client_id"), "app_123");
  assert.equal(url.searchParams.get("code_challenge"), "challenge-123");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("login_hint"), "wechat");
  assert.equal(url.searchParams.get("prompt"), "login");
});

test("server OidcVerifier validates RS256 JWT via JWKS and rejects invalid tokens", async () => {
  const { privateKey, issuer, clientId, transport } = createMockOidcFixture();
  const verifier = new OidcVerifier({ issuer, clientId }, transport);
  const now = Math.floor(Date.now() / 1000);

  const validJwt = signRs256Jwt(
    privateKey,
    { alg: "RS256", kid: "authing-key-1", typ: "JWT" },
    {
      sub: "user_wx_001",
      iss: issuer,
      aud: clientId,
      exp: now + 300,
      phone_number: "+8613800138000",
      nickname: "设计师小王",
    },
  );
  const verified = await verifier.verifyBearer(validJwt, now);
  assert.equal(verified.sub, "user_wx_001");
  assert.equal(verified.phone, "+8613800138000");
  assert.equal(verified.name, "设计师小王");

  // Expired token
  const expiredJwt = signRs256Jwt(
    privateKey,
    { alg: "RS256", kid: "authing-key-1", typ: "JWT" },
    { sub: "user_wx_001", iss: issuer, aud: clientId, exp: now - 300 },
  );
  await assert.rejects(() => verifier.verifyBearer(expiredJwt, now), /过期/);

  // Wrong issuer
  const wrongIssJwt = signRs256Jwt(
    privateKey,
    { alg: "RS256", kid: "authing-key-1", typ: "JWT" },
    { sub: "user_wx_001", iss: "https://evil.example.com/oidc", aud: clientId, exp: now + 300 },
  );
  await assert.rejects(() => verifier.verifyBearer(wrongIssJwt, now), /签发方/);

  // Tampered payload
  const parts = validJwt.split(".");
  const tampered = `${parts[0]}.${b64url(JSON.stringify({ sub: "admin", iss: issuer, aud: clientId, exp: now + 300 }))}.${parts[2]}`;
  await assert.rejects(() => verifier.verifyBearer(tampered, now), /签名校验失败/);
});

test("platform API enforces Bearer JWT when ALTERA_AUTH_REQUIRED=1 and recognizes verified OIDC user", async () => {
  const { privateKey, issuer, clientId, transport } = createMockOidcFixture();
  let offline = true;
  let keyReads = 0;
  const verifier = new OidcVerifier({ issuer, clientId }, async (url, options) => {
    if (offline) {
      throw new TypeError("private diagnostic", { cause: { code: "ENOTFOUND" } });
    }
    if (url.endsWith("jwks.json") && ++keyReads === 1) {
      throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } });
    }
    return transport(url, options);
  });
  const now = Math.floor(Date.now() / 1000);
  const validJwt = signRs256Jwt(
    privateKey,
    { alg: "RS256", kid: "authing-key-1", typ: "JWT" },
    { sub: "user_qq_42", iss: issuer, aud: clientId, exp: now + 300 },
  );

  const handler = createPlatform(
    {
      ALTERA_PLATFORM_ENABLED: "1",
      OPENROUTER_API_KEY: "sk-test-placeholder",
      ALTERA_AUTH_REQUIRED: "1",
    },
    {
      file: ":memory:",
      oidcVerifier: verifier,
    },
  );

  const callApi = (method, url, headers = {}, body = "") =>
    new Promise((resolve) => {
      const req = Readable.from(body ? [Buffer.from(body)] : []);
      req.method = method;
      req.url = url;
      req.headers = { host: "127.0.0.1:5179", origin: "http://127.0.0.1:5179", ...headers };
      let statusCode = 200;
      let raw = "";
      const res = {
        destroyed: false,
        setHeader() {},
        once() {},
        set statusCode(c) {
          statusCode = c;
        },
        get statusCode() {
          return statusCode;
        },
        end(chunk) {
          if (chunk) raw += String(chunk);
          resolve({ statusCode, json: raw ? JSON.parse(raw) : null });
        },
      };
      void handler(req, res);
    });

  // A DNS failure must neither authorize the request as a guest nor invalidate the session.
  const unavailable = await callApi("GET", "/capabilities", { authorization: `Bearer ${validJwt}` });
  assert.equal(unavailable.statusCode, 503);
  assert.match(unavailable.json.error, /登录.*ENOTFOUND/);
  assert.doesNotMatch(unavailable.json.error, /private diagnostic/);
  offline = false;
  // The same token works again, even if the first public key read is reset.
  const capRes = await callApi("GET", "/capabilities", { authorization: `Bearer ${validJwt}` });
  assert.equal(keyReads, 2);
  assert.equal(capRes.statusCode, 200);
  assert.equal(capRes.json.authenticated, true);
  assert.equal(capRes.json.authRequired, true);

  // Invalid Bearer token rejected with 401
  const badRes = await callApi("GET", "/capabilities", { authorization: "Bearer invalid.jwt.token" });
  assert.equal(badRes.statusCode, 401);

  // Unauthenticated POST /explorations rejected with 401 when ALTERA_AUTH_REQUIRED=1
  const unauthPost = await callApi(
    "POST",
    "/explorations",
    { "content-type": "application/json" },
    JSON.stringify({}),
  );
  assert.equal(unauthPost.statusCode, 401);

  // Authenticated edit task with JPEG primary image passes validation (no "请提交有效主图" 400)
  const cap = capRes.json;
  const editOffer = cap.catalog?.balanced?.edit;
  assert.ok(editOffer?.version);
  const jpegPrimary = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";
  const mockEditHandler = createPlatform(
    {
      ALTERA_PLATFORM_ENABLED: "1",
      OPENROUTER_API_KEY: "sk-test-placeholder",
      ALTERA_AUTH_REQUIRED: "1",
    },
    {
      file: ":memory:",
      oidcVerifier: verifier,
      transport: async () =>
        new Response(JSON.stringify({ data: [{ b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    },
  );
  const editRes = await new Promise((resolve) => {
    const req = Readable.from([
      Buffer.from(
        JSON.stringify({
          requestId: "11111111-1111-4111-8111-111111111111",
          task: "edit",
          quality: "balanced",
          version: editOffer.version,
          body: {
            image: jpegPrimary,
            prompts: ["把主体人物换成3D角色风格"],
          },
        }),
      ),
    ]);
    req.method = "POST";
    req.url = "/explorations";
    req.headers = {
      host: "127.0.0.1:5179",
      origin: "http://127.0.0.1:5179",
      "content-type": "application/json",
      authorization: `Bearer ${validJwt}`,
    };
    let statusCode = 200;
    let raw = "";
    const res = {
      destroyed: false,
      setHeader() {},
      once() {},
      set statusCode(c) {
        statusCode = c;
      },
      get statusCode() {
        return statusCode;
      },
      end(chunk) {
        if (chunk) raw += String(chunk);
        resolve({ statusCode, json: raw ? JSON.parse(raw) : null });
      },
    };
    void mockEditHandler(req, res);
  });
  assert.equal(editRes.statusCode, 200);
  assert.equal(editRes.json.items.length, 1);

  // JPEG SOF0 dimension parser preserves non-square portrait ratio for Ark size calculation
  const portraitJpegBytes = Buffer.from([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, // dummy APP0
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x04, 0x00, 0x03, 0x00, 0x01, 0x01, 0x11, 0x00, // SOF0: h=1024 (0x0400), w=768 (0x0300)
    0xff, 0xd9, // EOI
  ]);
  const portraitJpegUrl = `data:image/jpeg;base64,${portraitJpegBytes.toString("base64")}`;
  assert.deepEqual(imageDataUrlDimensions(portraitJpegUrl), [768, 1024]);
  assert.equal(arkOriginalSize(768, 1024), "1104x1472");
});

test("imageInstruction generates distinct isolated inputs for palette, composition, texture, mood, and multi-ref routing", () => {
  // 1. Composition only
  const compPrompt = imageInstruction("把主体人物换成这种风格", "subject", true, 0, {
    styleRefCount: 1,
    styleRefScopes: ["只作参考 · 构图"],
    multiImageSupported: true,
  });
  assert.match(compPrompt, /\[COMPOSITION from Image 2\]/);
  assert.match(compPrompt, /Strict isolation:/);
  assert.doesNotMatch(compPrompt, /Keep the entire background unchanged/);
  assert.doesNotMatch(compPrompt, /Preserve framing, aspect ratio, geometry/);

  // 2. Palette only (local extracted hex palette, no style image sent)
  const palPrompt = imageInstruction("换个配色", "both", true, 0, {
    styleRefCount: 0,
    paletteName: "莫兰迪冷灰",
    paletteColors: ["#6B7280", "#A5B4FC", "#F3F4F6"],
    multiImageSupported: true,
  });
  assert.match(palPrompt, /Recolor Image 1 using the target color palette/);
  assert.match(palPrompt, /\[COLOR PALETTE INPUT\]/);
  assert.match(palPrompt, /#6B7280/);

  // 3. Multi-ref per-image isolation: Image 2 = composition, Image 3 = texture, Image 4 = mood
  const multiPrompt = imageInstruction("融合风格", "both", true, 0, {
    styleRefCount: 3,
    styleRefScopes: ["只作参考 · 构图", "只作参考 · 质感", "只作参考 · 情绪"],
    moodTags: ["柔和逆光", "梦幻通透"],
    multiImageSupported: true,
  });
  assert.match(multiPrompt, /\[COMPOSITION from Image 2\]/);
  assert.match(multiPrompt, /\[TEXTURE & MATERIAL from Image 3\]/);
  assert.match(multiPrompt, /\[MOOD & LIGHTING from Image 4\]/);
  assert.match(multiPrompt, /\[MOOD KEYWORDS\]: 柔和逆光, 梦幻通透/);
});

test("sha256Fallback matches native crypto.subtle SHA-256 byte-for-byte for HTTP PKCE and storage", async () => {
  const { sha256Fallback } = await import(source("core/sha256.ts"));
  const { createHash } = await import("node:crypto");
  for (const sample of [
    "",
    "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
    "Altera Studio 中文 UTF-8 测试内容 2026",
    "a".repeat(200),
  ]) {
    const bytes = new TextEncoder().encode(sample);
    const actual = Buffer.from(sha256Fallback(bytes)).toString("hex");
    const expected = createHash("sha256").update(bytes).digest("hex");
    assert.equal(actual, expected, `mismatch for sample length ${sample.length}`);
  }
});
