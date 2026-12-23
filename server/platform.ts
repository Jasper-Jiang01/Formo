import { workflowClarification } from "../src/core/ai/workflowTask.ts";
import { ShareRepository } from "./shares.ts";
import { prepareChat, responseFormat, validatedContent, type ChatPlan } from "./prompts/v1.ts";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { RequestListener } from "node:http";
import type { AssistantAgentRequest } from "../src/core/assistantAgent.ts";
import { qualityNames, type CloudTask, type EditIntent, type PaymentChannel, type Quality } from "../src/core/platform.ts";
import { CREDIT_PACKS } from "../src/core/pricingPlans.ts";
import { createReconciler, publicOrder } from "./payments.ts";
import { ZpayOrderRejected, createZpayOrder, parseMoneyToCents, parseZpayConfig, verifyZpaySign } from "./zpay.ts";
import { runChatAgent } from "./harness/chatAgent.ts";
import {
  COMMAND_ROUTER_SYSTEM_PROMPT,
  commandContextSnapshotSchema,
  parseCommandToolDecision,
} from "../src/core/commandRouter.ts";
import {
  parseSubscriptionTier,
  SUBSCRIPTION_TIERS,
  tierAllowsDirectionCount,
  tierAllowsQuality,
  tierMaxDirections,
} from "../src/core/subscriptions.ts";
import {
  adaptChatPayload,
  adaptImagePayload,
  arkOriginalSize,
  buildOpenRouterImagePayload,
  decodeBase64DataUrl,
  extractOpenRouterImage,
  imageDataUrlDimensions,
  isChatImageModel,
  supportsMultiImageModel,
} from "../src/core/ai/providerAdapters.ts";
import { buildCatalog, multiImageCandidates, preferCandidateForIntent, type Candidate } from "./catalog.ts";
import { Budget, Rejected, type Reservation } from "./budget.ts";
import { createOidcVerifier, extractBearerToken, OidcUnavailable, type OidcVerifier } from "./auth.ts";
import { MemoryShareStore, type BudgetRepository, type ShareStore } from "./storage.ts";
import { createLangfuseTracer, type LangfuseTracer } from "./observability.ts";
import { isProductEventName, MetricsStore } from "./metrics.ts";
import { serializeRequest } from "./requestBody.ts";
import { runDesignHarness, type DesignHarnessInput } from "./harness/designAgent.ts";
import {
  classifyUpstreamError,
  readUpstreamErrorBody,
  type ClassifiedUpstreamError,
} from "./upstreamErrors.ts";
import type { StreamFn } from "@mariozechner/pi-agent-core";
type Dict = Record<string, unknown>;
function valid(condition: unknown, message = "请求参数无效"): asserts condition {
  if (!condition) throw new Rejected(400, message);
}
const isText = (s: unknown, max: number): s is string =>
  typeof s === "string" && s.length <= max && !!s.trim();
const png = (v: unknown) => typeof v === "string" && /^data:image\/png;base64,[\w+/]+=*$/.test(v);
const dataImg = (v: unknown) =>
  typeof v === "string" && /^data:image\/(?:png|jpeg);base64,[\w+/]+=*$/.test(v);
function prepare(task: CloudTask, input: Dict, quality: Quality): { path: string; bodies: Dict[]; chat?: ChatPlan } {
  valid(input && typeof input === "object" && !Array.isArray(input));
  if (task === "plan" || task === "vision") {
    const chat = prepareChat(task, input, quality);
    return { path: "/chat/completions", chat, bodies: [chat.payload] };
  }
  const multipart = task === "mask" || task === "extend";
  const { image, mask, image_size: size, styleImages, intent } = input;
  valid(
    task === "generate" ? !image : multipart ? png(image) : dataImg(image),
    "请提交有效主图",
  );
  valid(multipart ? png(mask) : !mask, "遮罩与任务不符");
  valid(
    !intent ||
      (task === "edit" &&
        (intent === "page_style" || intent === "icon_recolor" || intent === "photo_edit")),
    "编辑意图参数无效",
  );
  valid(
    !styleImages ||
      (task === "edit" &&
        Array.isArray(styleImages) &&
        styleImages.length <= 3 &&
        styleImages.every((item) => dataImg(item))),
    "参考图格式无效或数量超限",
  );
  valid(
    !size ||
      (["1280x720", "720x1280", "768x1024", "1024x1024"].includes(String(size)) &&
        typeof size === "string"),
  );
  const prompts = input.prompts ?? [input.prompt];
  valid(
    Array.isArray(prompts) &&
      prompts.length >= 1 &&
      prompts.length <= 12 &&
      prompts.every((p) => isText(p, 6000)),
  );
  valid(new Set(prompts).size === prompts.length, "请勿提交相同方向");
  const extraStyles = Array.isArray(styleImages) && styleImages.length ? styleImages : undefined;
  const targets = input.styleTargets;
  valid(targets === undefined || (extraStyles && Array.isArray(targets) && targets.length === extraStyles.length &&
    targets.every(t => t === null || (Number.isInteger(t) && t >= 0 && t < prompts.length))),
    "参考图方向与请求不符");
  const bodies: Dict[] = prompts.map((prompt, index) => {
    const selected = extraStyles?.filter((_, i) => !Array.isArray(targets) || targets[i] === null || targets[i] === index);
    const forbidText = /Do not add any text/.test(String(prompt));
    return {
      prompt,
      ...(image ? { image } : {}),
      ...(selected?.length ? { styleImages: selected } : {}),
      ...(multipart
        ? { mask }
        : {
            negative_prompt: forbidText
              ? "text, words, letters, captions, blurry, distorted, low quality"
              : "watermark, signature, blurry, distorted, low quality",
            ...(size ? { image_size: size } : {}),
          }),
    };
  });
  return { path: multipart ? "/images/edits" : "/images/generations", bodies };
}
// Only return the fields the canvas consumes. Never forward arbitrary provider errors or metadata.
function output(raw: Dict, chat?: ChatPlan, onSchemaMismatch?: (reason: string) => void) {
  if (chat) {
    const content = (raw.choices as { message?: { content?: string } }[])?.[0]?.message?.content;
    if (!isText(content, 40000)) return;
    const checked = validatedContent(chat, content, onSchemaMismatch);
    return checked ? { choices: [{ message: { content: checked } }] } : undefined;
  }
  const image =
    ((raw.images ?? raw.data) as { url?: string; b64_json?: string }[])?.[0] ??
    extractOpenRouterImage(raw);
  if (
    typeof image?.b64_json === "string" &&
    /^(iVBORw0KGgo|\/9j\/|UklGR)[\w+/]+=*$/.test(image.b64_json)
  )
    return { data: [{ b64_json: image.b64_json }] };
  if (typeof image?.url === "string" && URL.canParse(image.url)) {
    const url = new URL(image.url);
    if (url.protocol === "https:" && !url.username && !url.password)
      return { data: [{ url: image.url }] };
  }
}
export function storagePath(customFile?: string) {
  if (customFile === ":memory:") return customFile;
  if (customFile?.trim()) {
    const resolved = path.resolve(customFile.trim());
    mkdirSync(path.dirname(resolved), { recursive: true, mode: 0o700 });
    return resolved;
  }
  const dir = path.resolve("runtime");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return path.join(dir, "altera-usage.sqlite");
}
export function detectPlaceholderImagePayload(value: ReturnType<typeof output>): string | null {
  if (!value || !("data" in value) || !Array.isArray(value.data) || !value.data[0]) return null;
  const file = value.data[0]!;
  if ("b64_json" in file && typeof file.b64_json === "string") {
    const raw = file.b64_json.trim();
    if (!raw) return "模型返回了空图像，已自动退回本次积分";
    if (raw.startsWith("PHN2Zy") || raw.startsWith("<svg")) {
      return "检测到占位矢量图而非有效像素图，已自动退回本次积分";
    }
    const approxBytes = Math.floor((raw.length * 3) / 4);
    if (approxBytes < 32) {
      return "检测到异常空图/占位图，已自动退回本次积分";
    }
  } else if ("url" in file && typeof file.url === "string") {
    const u = file.url.trim();
    if (!u || !/^(https?:\/\/|data:image\/)/i.test(u)) {
      return "模型返回了无效图像地址，已自动退回本次积分";
    }
    if (u.startsWith("data:image/svg")) {
      return "检测到占位矢量图而非有效像素图，已自动退回本次积分";
    }
  }
  return null;
}

// Compare the exact bytes before settlement, independent of the provider's MIME label.
function imageIdentity(value: string, rawBase64 = false) {
  const match = /^data:image\/[\w.+-]+;base64,/i.exec(value);
  if (!match && !rawBase64) return value;
  const bytes = Buffer.from(value.slice(match?.[0].length ?? 0), "base64");
  return createHash("sha256").update(bytes).digest("hex");
}

export function createPlatform(
  env: Record<string, string>,
  options: {
    file?: string;
    transport?: typeof fetch;
    agentStreamFn?: StreamFn;
    budget?: BudgetRepository;
    shareStore?: ShareStore;
    oidcVerifier?: OidcVerifier | null;
    tracer?: LangfuseTracer;
  } = {},
): RequestListener {
  const { catalog, plans } = buildCatalog(env);
  const defaultTierId = parseSubscriptionTier(env.ALTERA_DEFAULT_TIER);
  // Membership is tied to the case-sensitive OIDC subject, never a display name.
  const invited = new Set((env.ALTERA_INVITED_SUBJECTS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  const inviteOnly = env.ALTERA_INVITE_ONLY === "1" || invited.size > 0;
  const authRequired = inviteOnly || env.ALTERA_AUTH_REQUIRED === "1";
  const metricsToken = env.ALTERA_METRICS_TOKEN?.trim();
  let eventsWindow = 0;
  let eventCount = 0;
  const parseUserList = (raw?: string) =>
    new Set(
      (raw || "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
  const unlimitedEntries = parseUserList(env.ALTERA_UNLIMITED_USERS);
  const teamEntries = parseUserList(env.ALTERA_TEAM_USERS);
  const proEntries = parseUserList(env.ALTERA_PRO_USERS);
  const buildTierMeta = (id: ReturnType<typeof parseSubscriptionTier>) =>
    id
      ? {
          id,
          label: SUBSCRIPTION_TIERS[id].label,
          allowedQualities: SUBSCRIPTION_TIERS[id].allowedQualities,
          maxDirections: SUBSCRIPTION_TIERS[id].maxDirections,
        }
      : undefined;
  const transport = options.transport ?? fetch;
  const zpayConfig = parseZpayConfig(env);
  const paymentsMeta = zpayConfig
    ? { enabled: true as const, provider: "zpay" as const, channels: zpayConfig.channels }
    : { enabled: false as const, channels: [] as PaymentChannel[] };
  const tracer = options.tracer ?? createLangfuseTracer(env, transport);
  const oidcVerifier =
    options.oidcVerifier !== undefined ? options.oidcVerifier : createOidcVerifier(env, transport);
  let tracker: BudgetRepository | undefined = options.budget;
  let reconciler: ReturnType<typeof createReconciler> | undefined;
  const getBudget = () => {
    tracker ??= new Budget(options.file ?? storagePath(env.ALTERA_USAGE_DB), env);
    if (!reconciler && zpayConfig && tracker instanceof Budget) {
      reconciler = createReconciler(tracker, zpayConfig, transport);
      tracker.onSweep = reconciler.sweep;
    }
    return tracker;
  };
  // The API server owns its live DB. Vite can load this module during a static build.
  if (tracker) getBudget();
  let shares: ShareRepository | undefined = options.shareStore
    ? new ShareRepository(options.shareStore)
    : undefined;
  let metrics: MetricsStore | undefined;
  const getMetrics = () => (metrics ??= new MetricsStore(options.file ?? storagePath(env.ALTERA_USAGE_DB)));
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    const send = (code: number, data: unknown) => {
      if (!res.destroyed) {
        res.statusCode = code;
        res.end(JSON.stringify(data));
      }
    };
    const url = req.url?.split("?")[0] ?? "";
    const post = req.method === "POST";
    try {
      if (!post && req.method !== "GET") throw new Rejected(405, "请求方法无效");
      // Server-to-server Zpay async notification (GET query or POST form, no Origin header).
      if (url === "/webhooks/zpay") {
        const sendText = (code: number, text: string) => {
          if (!res.destroyed) {
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.statusCode = code;
            res.end(text);
          }
        };
        if (!zpayConfig) return sendText(404, "fail");
        const params: Record<string, string> = {};
        const queryStr = req.url?.split("?")[1] ?? "";
        for (const [k, v] of new URLSearchParams(queryStr)) params[k] = v;
        if (post) {
          const chunks: Buffer[] = [];
          let total = 0;
          for await (const chunk of req) {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            total += buf.length;
            if (total > 32 * 1024) return sendText(413, "fail");
            chunks.push(buf);
          }
          const rawBody = Buffer.concat(chunks).toString("utf8").trim();
          if (rawBody) {
            if (req.headers["content-type"]?.includes("application/json")) {
              try {
                const parsed = JSON.parse(rawBody) as Record<string, unknown>;
                for (const [k, v] of Object.entries(parsed)) {
                  if (v !== undefined && v !== null) params[k] = String(v);
                }
              } catch {
                return sendText(400, "fail");
              }
            } else {
              for (const [k, v] of new URLSearchParams(rawBody)) params[k] = v;
            }
          }
        }
        if (
          params.pid !== zpayConfig.pid ||
          !verifyZpaySign(params, zpayConfig.pkey) ||
          params.trade_status !== "TRADE_SUCCESS"
        ) {
          return sendText(400, "fail");
        }
        const outTradeNo = params.out_trade_no?.trim();
        const tradeNo = params.trade_no?.trim() || "";
        const paidCents = parseMoneyToCents(params.money);
        if (!outTradeNo || !tradeNo || !params.type || paidCents <= 0) return sendText(400, "fail");
        const webhookBudget = getBudget();
        if (!(webhookBudget instanceof Budget)) return sendText(503, "fail");
        const settled = webhookBudget.markOrderPaidAndCredit(outTradeNo, tradeNo, paidCents, Date.now(), params.type);
        if (!settled.ok) return sendText(400, "fail");
        return sendText(200, "success");
      }
      const host = req.headers.host || "";
      if (
        (req.headers.origin &&
          !["http://" + host, "https://" + host].includes(req.headers.origin)) ||
        (post &&
          (!req.headers.origin || !req.headers["content-type"]?.startsWith("application/json")))
      )
        throw new Rejected(403, "请从画布发起请求");
      if (post && url === "/events") {
        // Bounded per-process ceiling, including anonymous clients behind a proxy.
        const minute = Math.floor(Date.now() / 60_000);
        if (eventsWindow !== minute) {
          eventsWindow = minute;
          eventCount = 0;
        }
        if (++eventCount > 600) throw new Rejected(429, "事件上报过于频繁");
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of req) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.length;
          if (total > 8 * 1024) throw new Rejected(413, "埋点请求体过大");
          chunks.push(buf);
        }
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
        } catch {
          throw new Rejected(400, "埋点请求格式无效");
        }
        if (!parsed || !isProductEventName(parsed.event)) {
          throw new Rejected(400, "未知埋点事件");
        }
        const sessionId =
          typeof parsed.sessionId === "string" && parsed.sessionId.trim()
            ? parsed.sessionId.trim()
            : "anon";
        const reason = typeof parsed.reason === "string" ? parsed.reason : undefined;
        const meta =
          parsed.meta && typeof parsed.meta === "object" && !Array.isArray(parsed.meta)
            ? (parsed.meta as Record<string, unknown>)
            : undefined;
        getMetrics().record({ sessionId, event: parsed.event, reason, meta });
        return send(202, { ok: true });
      }
      if (!post && url === "/metrics/daily") {
        if (!metricsToken || req.headers.authorization !== "Bearer " + metricsToken)
          throw new Rejected(403, "仅管理员可以查看统计");
        const queryStr = req.url?.split("?")[1] ?? "";
        const params = new URLSearchParams(queryStr);
        const daysParam = Number(params.get("days") || "7");
        const days = Number.isInteger(daysParam) ? Math.max(1, Math.min(90, daysParam)) : 7;
        return send(200, getMetrics().dailySummary(days));
      }
      const sharing = url === "/shares" || url.startsWith("/shares/");
      const bearer = extractBearerToken(req.headers.authorization);
      const paymentRoute = url.startsWith("/payments/");
      if (paymentRoute && !bearer) throw new Rejected(401, "请先登录后管理充值订单");
      if (!plans.size && !sharing && !paymentRoute) {
        if (post) throw new Rejected(503, "平台模型尚未接入，可继续在本机编辑");
        if (!bearer && !req.headers.cookie?.includes("altera_guest=")) {
          const usage = { limit: 0, available: 0, held: 0, resetsAt: "", recent: [] };
          if (url === "/capabilities") return send(200, { catalog, usage, maxTask: 0, authRequired, authenticated: false, payments: paymentsMeta });
          if (url === "/usage") return send(200, usage);
        }
      }
      const budget = getBudget();
      let user: string;
      let cookie: string | undefined;
      let authenticated = false;
      let admitted = !inviteOnly;
      let userTierId = defaultTierId;
      if (bearer) {
        if (!oidcVerifier) {
          throw new Rejected(503, "登录验证服务暂未开放，你可以直接在本机免费体验");
        }
        try {
          const verified = await oidcVerifier.verifyBearer(bearer);
          admitted = !inviteOnly || invited.has(verified.sub);
          user = `oidc:${verified.sub}`;
          authenticated = true;
          const verifiedPhone = verified.phoneVerified ? verified.phone : undefined;
          const candidates = [
            verified.sub,
            user,
            verified.emailVerified ? verified.email : undefined,
            verifiedPhone,
            verifiedPhone?.replace(/^\+86/, ""),
          ]
            .filter((v): v is string => Boolean(v))
            .map((v) => v.trim().toLowerCase());
          if (
            candidates.some((c) => unlimitedEntries.has(c)) &&
            budget instanceof Budget
          ) {
            budget.grantUnlimited(user);
          }
          if (candidates.some((c) => teamEntries.has(c))) {
            userTierId = "team";
          } else if (candidates.some((c) => proEntries.has(c))) {
            userTierId = "pro";
          }
        } catch (err) {
          if (err instanceof OidcUnavailable) throw new Rejected(503, err.message);
          throw new Rejected(
            401,
            err instanceof Error ? err.message : "登录态已过期，请重新登录",
          );
        }
      } else {
        const guest = await budget.session(
          req.headers.cookie?.match(/(?:^|;\s*)altera_guest=([^;]+)/)?.[1],
        );
        user = guest.user;
        cookie = guest.cookie;
        if (cookie) res.setHeader("Set-Cookie", cookie);
        const guestClean = user.trim().toLowerCase();
        if (teamEntries.has(guestClean)) {
          userTierId = "team";
        } else if (proEntries.has(guestClean)) {
          userTierId = "pro";
        }
      }
      const publicShare = !post && /^\/shares\/[a-f0-9]{32}$/.test(url);
      if (inviteOnly && !publicShare && (sharing || post || authenticated && !admitted)) {
        if (!authenticated) throw new Rejected(401, "请先登录内测账号");
        if (!admitted) throw new Rejected(403, "该账号未获内测邀请，仍可使用本机编辑");
      }
      if (paymentRoute && !authenticated) throw new Rejected(401, "请先登录后管理充值订单");
      const tierId = userTierId;
      const tierMeta = buildTierMeta(tierId);
      if (sharing) {
        shares ??= new ShareRepository(
          budget instanceof Budget ? budget.db : new MemoryShareStore(),
        );
        return send(post && url === "/shares" ? 201 : 200, await shares.handle(req, url, user));
      }
      if (!post) {
        if (url === "/capabilities")
          return send(200, {
            catalog,
            usage: await budget.usage(user, Date.now(), tierId),
            maxTask: plans.size ? budget.maxTask : 0,
            agentPlan: env.ALTERA_AGENT_HARNESS !== "0",
            authRequired,
            authenticated,
            payments: paymentsMeta,
            ...(tierMeta ? { tier: tierMeta } : {}),
          });
        if (url === "/usage") return send(200, await budget.usage(user, Date.now(), tierId));
        if (url === "/payments/history") {
          if (!(budget instanceof Budget)) throw new Rejected(503, "当前存储后端不支持订单查询");
          return send(200, { orders: budget.recentOrders(user).map(order => publicOrder(order)), ledger: budget.recentCredits(user) });
        }
        if (url === "/payments/status") {
          if (!(budget instanceof Budget)) throw new Rejected(503, "当前存储后端不支持订单查询");
          const queryStr = req.url?.split("?")[1] ?? "";
          const orderId = new URLSearchParams(queryStr).get("orderId")?.trim();
          valid(orderId && orderId.length <= 64, "缺少订单号");
          const order = budget.getPaymentOrder(orderId);
          if (!order || order.user !== user) throw new Rejected(404, "未找到该支付订单");
          const warning = await reconciler?.check(order);
          const current = budget.getPaymentOrder(order.id)!;
          return send(200, { ...publicOrder(current), warning: current.status === "paid" ? undefined : warning });
        }
        const id = url.match(/^\/explorations\/([\da-f-]{36})$/i)?.[1];
        const row = id && (await budget.status(user, id));
        if (!row) throw new Rejected(404, "没有找到该任务");
        return send(200, row);
      }
      if (authRequired && !authenticated) {
        throw new Rejected(401, "请先登录后使用云端 AI 服务");
      }
      if (!authenticated && cookie) throw new Rejected(401, "试用会话已过期，请刷新后重试");
      // Router and assistant calls are free to the user, but must still reserve
      // provider exposure and honour platform concurrency before sending anything.
      const reserveHelper = async (primary: Candidate, backup?: Candidate) => {
        const record: Reservation = {
          id: randomUUID(), user, task: "plan", hash: url, units: 0, freeHelper: true,
          upper: primary.units + (backup?.units ?? 0), model: primary.model,
        };
        await budget.reserve(record);
        let exposure = primary.units;
        return {
          backup() { exposure = record.upper; },
          finish() {
            return budget.finish(record, res.destroyed ? "cancelled" : res.statusCode >= 400 ? "failed" : "ready",
              0, exposure, primary.model, exposure > primary.units);
          },
        };
      };
      if (url === "/payments/create") {
        if (!zpayConfig) throw new Rejected(503, "在线支付尚未开通，请先配置 Zpay 商户参数");
        if (!(budget instanceof Budget)) throw new Rejected(503, "当前存储后端不支持在线支付");
        let paySize = 0;
        const payChunks: Buffer[] = [];
        for await (const b of req) {
          paySize += b.length;
          if (paySize > 8 * 1024) throw new Rejected(413, "请求体过大");
          payChunks.push(b);
        }
        let body: { packId?: unknown; channel?: unknown };
        try {
          body = JSON.parse(Buffer.concat(payChunks).toString("utf8"));
        } catch {
          throw new Rejected(400, "支付请求格式无效");
        }
        const pack = CREDIT_PACKS.find((p) => p.id === body?.packId);
        valid(pack, "未知的积分包方案");
        const channel = body?.channel === "wxpay" ? "wxpay" : "alipay";
        valid(zpayConfig.channels.includes(channel), "当前支付方式未开通");
        const credits = pack.baseCredits + pack.bonusCredits;
        const orderId = `FM${Date.now()}${randomBytes(4).toString("hex")}`;
        const proto =
          (typeof req.headers["x-forwarded-proto"] === "string"
            ? req.headers["x-forwarded-proto"].split(",")[0]?.trim()
            : undefined) ||
          (req.headers.origin?.startsWith("https://") ? "https" : "http");
        const publicBase = zpayConfig.notifyBaseUrl || `${proto}://${host}`;
        const clientIp =
          (typeof req.headers["x-forwarded-for"] === "string"
            ? req.headers["x-forwarded-for"].split(",")[0]?.trim()
            : undefined) ||
          req.socket?.remoteAddress?.replace(/^::ffff:/, "") ||
          "127.0.0.1";
        budget.createPaymentOrder({
          id: orderId,
          user,
          provider: "zpay",
          channel,
          packId: pack.id,
          credits,
          amountCents: Math.round(pack.price * 100),
          createdAt: Date.now(),
        });
        const gateway = await createZpayOrder(
          zpayConfig,
          {
            outTradeNo: orderId,
            channel,
            name: `Formo ${pack.name} (${credits}积分)`,
            moneyYuan: pack.price,
            notifyUrl: `${publicBase}/api/v1/webhooks/zpay`,
            returnUrl: `${publicBase}/#/workspace`,
            clientIp,
          },
          transport,
        ).catch((error: unknown) => {
          if (error instanceof ZpayOrderRejected) {
            budget.failOrder(orderId);
            throw new Rejected(502, "支付平台拒绝创建订单，请重选支付方式");
          }
          throw new Rejected(502, "暂时无法确认下单结果，请先查看充值记录，勿重复支付");
        });
        if (gateway.tradeNo && !budget.bindReceipt(orderId, gateway.tradeNo)) {
          throw new Rejected(502, "支付流水异常，请联系管理员核实");
        }
        return send(200, {
          orderId,
          packId: pack.id,
          packName: pack.name,
          credits,
          amount: pack.price,
          channel,
          tradeNo: gateway.tradeNo,
          payUrl: gateway.payUrl,
          qrCode: gateway.qrCode,
          qrImage: gateway.qrImage,
        });
      }
      if (url === "/command-route") {
        let routeSize = 0;
        const routeChunks: Buffer[] = [];
        for await (const b of req) {
          routeSize += b.length;
          if (routeSize > 32 * 1024) throw new Rejected(413, "请求体过大");
          routeChunks.push(b);
        }
        let body: { text?: unknown; context?: unknown };
        try {
          body = JSON.parse(Buffer.concat(routeChunks).toString("utf8"));
        } catch {
          throw new Rejected(400, "请求格式无效");
        }
        valid(isText(body?.text, 1200), "缺少需求文本");
        const parsedCtx = commandContextSnapshotSchema.safeParse(body?.context);
        valid(parsedCtx.success, "画布上下文参数无效");
        const planOffer = catalog.fast.plan ?? catalog.balanced.plan ?? catalog.high.plan;
        const planRoute = planOffer ? plans.get(planOffer.version) : undefined;
        if (!planRoute) return send(200, { fallback: true });

        const ctx = parsedCtx.data;
        const userMsg = [
          `当前画布上下文：${JSON.stringify(ctx)}`,
          `用户输入：${body.text.trim()}`,
        ].join("\n");
        const ctrl = new AbortController();
        res.once("close", () => ctrl.abort());

        const tryRouteCandidate = async (cand: Candidate) => {
          const rawPayload = adaptChatPayload(cand.url, {
            model: cand.model,
            temperature: 0,
            max_tokens: 220,
            messages: [
              { role: "system", content: COMMAND_ROUTER_SYSTEM_PROMPT },
              { role: "user", content: userMsg },
            ],
          }).body;
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
            Authorization: "Bearer " + cand.key,
            ...(cand.url.startsWith("https://openrouter.ai/")
              ? { "X-Title": "Altera Studio" }
              : {}),
          };
          const upstream = await transport(cand.url + "/chat/completions", {
            method: "POST",
            headers,
            body: JSON.stringify(rawPayload),
            redirect: "error",
            signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(8000)]),
          });
          if (!upstream.ok) {
            const errBody = await readUpstreamErrorBody(upstream);
            const classified = classifyUpstreamError(upstream.status, errBody, {
              provider: cand.provider,
              model: cand.model,
            });
            console.warn(
              `[platform/command-route] upstream failed: provider=${cand.provider} model=${cand.model} status=${upstream.status} kind=${classified.kind}${classified.code ? ` code=${classified.code}` : ""}`,
            );
            return null;
          }
          const json = (await upstream.json()) as {
            choices?: { message?: { content?: string } }[];
          };
          const decision = parseCommandToolDecision(json.choices?.[0]?.message?.content ?? "");
          if (!decision) return null;
          // Enforce hard safety rule: never emit edit_image when no image is selected
          if (decision.tool === "edit_image" && !ctx.hasSelectedImage) {
            return {
              decision: {
                tool: "generate_visual" as const,
                prompt: decision.prompt,
                reply: decision.reply,
              },
              model: cand.model,
            };
          }
          return { decision, model: cand.model };
        };

        const helper = await reserveHelper(planRoute.primary, planRoute.backup);
        try {
          const primaryRes = await tryRouteCandidate(planRoute.primary);
          if (primaryRes) return send(200, primaryRes);
          if (!ctrl.signal.aborted && planRoute.backup) {
            helper.backup();
            const backupRes = await tryRouteCandidate(planRoute.backup);
            if (backupRes) return send(200, backupRes);
          }
          return send(200, { fallback: true, reason: "模型未返回有效指令，改用本机解析" });
        } catch {
          return send(200, { fallback: true, reason: "云端路由失败，改用本机解析" });
        } finally {
          await helper.finish();
        }
      }
      if (url === "/intent") {
        let intentSize = 0;
        const intentChunks: Buffer[] = [];
        for await (const b of req) {
          intentSize += b.length;
          if (intentSize > 16 * 1024) throw new Rejected(413, "请求体过大");
          intentChunks.push(b);
        }
        let body: { text?: unknown; hasImage?: unknown };
        try {
          body = JSON.parse(Buffer.concat(intentChunks).toString("utf8"));
        } catch {
          throw new Rejected(400, "请求格式无效");
        }
        valid(isText(body?.text, 1000), "缺少需求文本");
        const planOffer = catalog.fast.plan ?? catalog.balanced.plan ?? catalog.high.plan;
        const planRoute = planOffer ? plans.get(planOffer.version) : undefined;
        if (!planRoute) throw new Rejected(503, "暂无可用分类模型");
        const sys = [
          "你是设计意图路由器。只返回严格 JSON：{\"mode\":\"visual\"|\"poster\",\"scope\":\"subject\"|\"background\"|\"both\"}。",
          "规则：用户想修改画面、增删物体、换背景/场景/氛围/画风、生成纯图像/插画/图标 → mode=\"visual\"；",
          "只有当用户明确要做带标题/文案/活动信息的排版海报或宣传卡 → mode=\"poster\"。",
          "scope：只改主体/人物/图标用 \"subject\"，只改背景/环境用 \"background\"，其余用 \"both\"。",
        ].join("\n");
        const userMsg = `是否已有图片：${body.hasImage ? "是" : "否"}\n用户需求：${body.text.trim()}`;
        const tryIntentCandidate = async (cand: Candidate) => {
          const rawPayload = adaptChatPayload(cand.url, {
            model: cand.model,
            temperature: 0,
            max_tokens: 80,
            messages: [
              { role: "system", content: sys },
              { role: "user", content: userMsg },
            ],
          }).body;
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
            Authorization: "Bearer " + cand.key,
            ...(cand.url.startsWith("https://openrouter.ai/")
              ? { "X-Title": "Altera Studio" }
              : {}),
          };
          const upstream = await transport(cand.url + "/chat/completions", {
            method: "POST",
            headers,
            body: JSON.stringify(rawPayload),
            redirect: "error",
            signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(8000)]),
          });
          if (!upstream.ok) {
            const errBody = await readUpstreamErrorBody(upstream);
            const classified = classifyUpstreamError(upstream.status, errBody, {
              provider: cand.provider,
              model: cand.model,
            });
            console.warn(
              `[platform/intent] upstream failed: provider=${cand.provider} model=${cand.model} status=${upstream.status} kind=${classified.kind}${classified.code ? ` code=${classified.code}` : ""}`,
            );
            return null;
          }
          const json = (await upstream.json()) as {
            choices?: { message?: { content?: string } }[];
          };
          const rawText = (json.choices?.[0]?.message?.content ?? "")
            .replace(/<think>[\s\S]*?<\/think>/gi, "")
            .trim();
          const start = rawText.indexOf("{");
          const end = rawText.lastIndexOf("}");
          if (start >= 0 && end > start) {
            const parsed = JSON.parse(rawText.slice(start, end + 1)) as {
              mode?: string;
              scope?: string;
            };
            const mode =
              parsed.mode === "visual" || parsed.mode === "poster" ? parsed.mode : undefined;
            const scope =
              parsed.scope === "subject" ||
              parsed.scope === "background" ||
              parsed.scope === "both"
                ? parsed.scope
                : "both";
            if (mode) return { mode, scope, model: cand.model };
          }
          return null;
        };
        const ctrl = new AbortController();
        res.once("close", () => ctrl.abort());
        const helper = await reserveHelper(planRoute.primary, planRoute.backup);
        try {
          const primaryRes = await tryIntentCandidate(planRoute.primary);
          if (primaryRes) return send(200, primaryRes);
          if (!ctrl.signal.aborted && planRoute.backup) {
            helper.backup();
            const backupRes = await tryIntentCandidate(planRoute.backup);
            if (backupRes) return send(200, backupRes);
          }
          return send(200, { fallback: true });
        } catch {
          return send(200, { fallback: true, reason: "意图识别失败，改用本机解析" });
        } finally {
          await helper.finish();
        }
      }
      if (url === "/assistant") {
        let assistSize = 0;
        const assistChunks: Buffer[] = [];
        for await (const b of req) {
          assistSize += b.length;
          if (assistSize > 64 * 1024) throw new Rejected(413, "助手请求体过大");
          assistChunks.push(b);
        }
        let body: AssistantAgentRequest;
        try {
          body = JSON.parse(Buffer.concat(assistChunks).toString("utf8")) as AssistantAgentRequest;
        } catch {
          throw new Rejected(400, "请求格式无效");
        }
        valid(isText(body?.message, 1200), "缺少对话内容");
        valid(
          Boolean(body?.canvas && Array.isArray(body.canvas.nodes) && Array.isArray(body.canvas.edges)),
          "缺少有效的画布上下文",
        );
        const planOffer = catalog.balanced.plan ?? catalog.fast.plan ?? catalog.high.plan;
        const planRoute = planOffer ? plans.get(planOffer.version) : undefined;
        if (!planRoute) throw new Rejected(503, "暂无可用的对话规划模型，请检查服务端模型配置");

        const ctrl = new AbortController();
        res.once("close", () => ctrl.abort());
        const helper = await reserveHelper(planRoute.primary, planRoute.backup);
        try {
          const primaryRes = await runChatAgent({
            candidate: planRoute.primary,
            input: body,
            signal: ctrl.signal,
            timeoutMs: 25_000,
          });
          return send(200, primaryRes);
        } catch (primaryErr) {
          if (!ctrl.signal.aborted && planRoute.backup) {
            try {
              helper.backup();
              const backupRes = await runChatAgent({
                candidate: planRoute.backup,
                input: body,
                signal: ctrl.signal,
                timeoutMs: 25_000,
              });
              return send(200, backupRes);
            } catch (backupErr) {
              const msg = backupErr instanceof Error ? backupErr.message : "备用模型调用失败";
              return send(502, { error: `AI 助手暂时不可用：${msg}` });
            }
          }
          const msg = primaryErr instanceof Error ? primaryErr.message : "对话模型调用失败";
          return send(502, { error: `AI 助手暂时不可用：${msg}` });
        } finally {
          await helper.finish();
        }
      }
      if (url === "/agent/plan") {
        let agentSize = 0;
        const agentChunks: Buffer[] = [];
        for await (const b of req) {
          agentSize += b.length;
          if (agentSize > 4 * 1024 * 1024) throw new Rejected(413, "规划请求体过大");
          agentChunks.push(b);
        }
        const agentBytes = Buffer.concat(agentChunks);
        let agentReq: {
          requestId: string;
          version: string;
          quality: Quality;
          input: DesignHarnessInput;
        };
        try {
          agentReq = JSON.parse(agentBytes.toString("utf8"));
        } catch {
          throw new Rejected(400, "请求格式无效");
        }
        valid(
          agentReq &&
            typeof agentReq.requestId === "string" &&
            typeof agentReq.quality === "string" &&
            /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(agentReq.requestId) &&
            agentReq.input &&
            (agentReq.input.mode === "visual" || agentReq.input.mode === "poster") &&
            isText(agentReq.input.briefText, 6000),
          "规划参数无效",
        );
        valid(
          !agentReq.input.references ||
            (Array.isArray(agentReq.input.references) &&
              agentReq.input.references.length <= 3 &&
              agentReq.input.references.every(
                (r) =>
                  r &&
                  typeof r === "object" &&
                  dataImg(r.image) &&
                  isText(r.scope, 120),
              )),
          "参考图格式无效或数量超限",
        );
        valid(
          !agentReq.input.allowedLayouts ||
            (Array.isArray(agentReq.input.allowedLayouts) &&
              agentReq.input.allowedLayouts.length >= 1 &&
              agentReq.input.allowedLayouts.length <= 4 &&
              agentReq.input.allowedLayouts.every((l) =>
                ["hero", "ticket", "split", "grid"].includes(l),
              )),
          "版式约束参数无效",
        );
        valid(
          !agentReq.input.paletteColors ||
            (Array.isArray(agentReq.input.paletteColors) &&
              agentReq.input.paletteColors.length <= 8 &&
              agentReq.input.paletteColors.every((c) => typeof c === "string" && c.length <= 32)),
          "色板参数无效",
        );
        valid(
          !agentReq.input.designIrSummary || isText(agentReq.input.designIrSummary, 600),
          "设计仲裁摘要过长",
        );
        const { requestId: id, version, quality, input } = agentReq;
        const plan = plans.get(version);
        const hasRefs = Boolean(input.references?.length);
        const expectedVersion = hasRefs
          ? catalog[quality]?.vision?.version ?? catalog[quality]?.plan?.version
          : catalog[quality]?.plan?.version;
        if (!plan || !Object.hasOwn(catalog, quality) || expectedVersion !== version)
          throw new Rejected(409, "平台能力已变化，请刷新后重试");
        if (!tierAllowsQuality(tierId, quality)) {
          throw new Rejected(
            403,
            `当前订阅方案（${tierMeta?.label ?? "免费体验"}）暂不支持「${qualityNames[quality]}」档位，请切换为可用档位`,
          );
        }
        const agentDirectionCount =
          typeof input.directionCount === "number" ? input.directionCount : 1;
        if (!tierAllowsDirectionCount(tierId, agentDirectionCount)) {
          throw new Rejected(
            403,
            `当前订阅方案（${tierMeta?.label ?? "免费体验"}）单次最多支持 ${tierMaxDirections(tierId)} 个方向，请减少方向数`,
          );
        }
        const maxSteps = Math.min(5, Math.max(1, Math.round(input.maxSteps ?? 3)));
        const maxUnits = plan.offer.units * maxSteps;
        const record: Reservation = {
          tier: tierId,
          id,
          user,
          task: hasRefs ? "vision" : "plan",
          hash: createHash("sha256").update(agentBytes).digest("hex"),
          units: maxUnits,
          upper: maxUnits,
          model: plan.primary.model,
        };
        await budget.reserve(record);
        const agentStart = Date.now();
        const ctrl = new AbortController();
        res.once("close", () => ctrl.abort());
        let finished = false;
        let spend = 0;
        let activeCandidate = plan.primary;
        let usedAgentBackup = false;
        try {
          let result;
          try {
            result = await runDesignHarness({
              candidate: plan.primary,
              input: { ...input, maxSteps },
              signal: ctrl.signal,
              streamFn: options.agentStreamFn,
            });
          } catch (primaryErr) {
            const msg = primaryErr instanceof Error ? primaryErr.message : "";
            const isDefinitiveFail =
              /\b(401|402|404|429|503)\b|SetLimitExceeded|InvalidEndpointOrModel|ModelNotOpen|AuthenticationError/i.test(
                msg,
              );
            if (!ctrl.signal.aborted && isDefinitiveFail && plan.backup) {
              console.warn(
                `[platform/agent] primary failed (${plan.primary.provider}/${plan.primary.model}), falling back to ${plan.backup.provider}/${plan.backup.model}`,
              );
              activeCandidate = plan.backup;
              usedAgentBackup = true;
              result = await runDesignHarness({
                candidate: plan.backup,
                input: { ...input, maxSteps },
                signal: ctrl.signal,
                streamFn: options.agentStreamFn,
              });
            } else {
              throw primaryErr;
            }
          }
          const expectedCount = Math.min(12, Math.max(1, Math.round(input.directionCount ?? 3)));
          const committedOk = Boolean(
            result.plan && result.plan.directions.length >= expectedCount,
          );
          const stepUnits = Math.min(plan.offer.units, activeCandidate.units);
          spend = Math.min(maxUnits, Math.max(1, result.turns) * stepUnits);
          const charge = ctrl.signal.aborted || !committedOk ? 0 : Math.min(maxUnits, spend);
          const agentStatus = ctrl.signal.aborted
            ? "cancelled"
            : committedOk
              ? "ready"
              : "failed";
          await budget.finish(
            record,
            agentStatus,
            charge,
            spend,
            activeCandidate.model,
            usedAgentBackup,
          );
          finished = true;
          void tracer.recordGeneration({
            requestId: id,
            userId: user,
            name: "altera.agent.plan",
            task: "agent_plan",
            quality,
            model: activeCandidate.model,
            backup: usedAgentBackup,
            status: agentStatus,
            latencyMs: Date.now() - agentStart,
            units: charge,
            tags: [
              ...(result.stoppedByLimit ? ["stopped_by_limit"] : []),
              ...(!committedOk ? ["uncommitted_plan"] : []),
              ...(hasRefs ? ["multimodal"] : []),
              ...(input.paletteOverride ? ["palette_override"] : []),
            ],
            input: {
              mode: input.mode,
              briefText: input.briefText,
              directionCount: input.directionCount,
              allowedLayouts: input.allowedLayouts,
              paletteOverride: Boolean(input.paletteOverride),
              referenceCount: input.references?.length ?? 0,
            },
            output: {
              turns: result.turns,
              toolCalls: result.toolCalls,
              stoppedByLimit: result.stoppedByLimit,
              directions: result.plan?.directions?.length ?? 0,
              trace: result.trace.map((t) => ({
                step: t.step,
                type: t.type,
                tool: t.tool,
                timeMs: t.timeMs,
                ...(t.detail ? { detail: t.detail } : {}),
              })),
            },
          });
          return send(200, {
            requestId: id,
            result,
            usage: await budget.usage(user, Date.now(), tierId),
          });
        } catch (err) {
          await budget.finish(record, "failed", 0, spend, activeCandidate.model, usedAgentBackup);
          finished = true;
          void tracer.recordGeneration({
            requestId: id,
            userId: user,
            name: "altera.agent.plan",
            task: "agent_plan",
            quality,
            model: activeCandidate.model,
            backup: usedAgentBackup,
            status: "failed",
            latencyMs: Date.now() - agentStart,
            units: 0,
            input: { mode: input.mode, briefText: input.briefText },
            error: err instanceof Error ? err.message : "设计规划 Agent 执行失败",
          });
          return send(502, {
            error: err instanceof Error ? err.message : "设计规划 Agent 执行失败",
            requestId: id,
          });
        } finally {
          if (!finished) await budget.finish(record, "failed", 0, spend, record.model, false);
        }
      }
      if (url !== "/explorations") throw new Rejected(404, "未知任务");
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const b of req) {
        size += b.length;
        if (size > 12 * 1024 * 1024) throw new Rejected(413, "请缩小图片或减少参考图");
        chunks.push(b);
      }
      const bytes = Buffer.concat(chunks);
      let request: {
        requestId: string;
        version: string;
        task: CloudTask;
        quality: Quality;
        body: Dict;
      };
      try {
        request = JSON.parse(bytes.toString("utf8"));
      } catch {
        throw new Rejected(400, "请求格式无效");
      }
      valid(
        request &&
          typeof request.requestId === "string" &&
          typeof request.quality === "string" &&
          typeof request.task === "string" &&
          /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(request.requestId),
      );
      const { requestId: id, version, task, quality, body } = request;
      const plan = plans.get(version);
      if (!plan || !Object.hasOwn(catalog, quality) || !Object.hasOwn(catalog[quality], task) ||
          catalog[quality][task]?.version !== version)
        throw new Rejected(409, "平台能力已变化，请刷新后重试");
      if (!tierAllowsQuality(tierId, quality)) {
        throw new Rejected(
          403,
          `当前订阅方案（${tierMeta?.label ?? "免费体验"}）暂不支持「${qualityNames[quality]}」档位，请切换为可用档位`,
        );
      }
      const work = prepare(task, body, quality);
      const workflow = (task === "plan" || task === "vision") && body.operation === "workflow";
      if (workflow && !tierAllowsDirectionCount(tierId, body.limit as number))
        throw new Rejected(403, "探索方向数超过当前方案上限");
      const requestedDirections =
        task === "plan" || task === "vision"
          ? typeof body.directionCount === "number"
            ? body.directionCount
            : 1
          : work.bodies.length;
      if (!tierAllowsDirectionCount(tierId, requestedDirections)) {
        throw new Rejected(
          403,
          `当前订阅方案（${tierMeta?.label ?? "免费体验"}）单次最多支持 ${tierMaxDirections(tierId)} 个方向，请减少方向数`,
        );
      }
      let routed = task === "edit"
        ? preferCandidateForIntent(plan, quality, body.intent as EditIntent | undefined)
        : { primary: plan.primary, backup: plan.backup };
      // Never discard an approved reference on an intent-based switch or a provider retry.
      if (task === "edit" && Array.isArray(body.styleImages) && body.styleImages.length) {
        const [primary, backup] = multiImageCandidates(plan);
        if (!primary) throw new Rejected(409, "当前模型不支持多图，请重新确认发送图片");
        routed = { primary, backup };
      }
      const count = work.bodies.length;
      const record: Reservation = {
        tier: tierId,
        id,
        user,
        task,
        hash: createHash("sha256").update(bytes).digest("hex"),
        units: count * plan.offer.units,
        upper: count * (routed.primary.units + (routed.backup?.units ?? 0)),
        model: routed.primary.model,
      };
      // If client disconnected and retried the exact same requestId + payload after completion,
      // return the persisted result idempotently with zero extra charge.
      const cachedResult = await budget.getCachedResult?.(user, id, record.hash);
      if (cachedResult) {
        return send(200, {
          ...cachedResult,
          recovered: true,
          usage: await budget.usage(user, Date.now(), tierId),
        });
      }
      await budget.reserve(record);
      const runStart = Date.now();
      const ctrl = new AbortController();
      res.once("close", () => ctrl.abort());
      let spend = 0,
        successful = 0,
        charge = 0,
        usedBackup = false;
      const names = new Set<string>();
      const adaptPayload = (candidate: Candidate, payload: Dict): Dict => {
        if (work.path === "/chat/completions") {
          return adaptChatPayload(candidate.url, { ...payload, model: candidate.model }).body;
        }
        if (work.path !== "/images/generations") return payload;
        const { styleImages, ...rest } = payload;
        if (isChatImageModel(candidate.url, candidate.model)) {
          const images: string[] = [];
          if (typeof rest.image === "string") images.push(rest.image);
          if (
            Array.isArray(styleImages) &&
            styleImages.length > 0 &&
            supportsMultiImageModel(candidate.url, candidate.model)
          ) {
            for (const ref of styleImages) {
              if (typeof ref === "string") images.push(ref);
            }
          }
          return buildOpenRouterImagePayload(
            candidate.model,
            String(rest.prompt ?? ""),
            images,
            typeof rest.image_size === "string" ? rest.image_size : undefined,
          );
        }
        const dims =
          typeof rest.image === "string" &&
          !rest.image_size &&
          !rest.size &&
          candidate.url.startsWith("https://ark.cn-beijing.volces.com/")
            ? imageDataUrlDimensions(rest.image)
            : null;
        const withSize = dims ? { ...rest, size: arkOriginalSize(dims[0], dims[1]) } : rest;
        const withMulti =
          typeof withSize.image === "string" &&
          Array.isArray(styleImages) &&
          styleImages.length > 0 &&
          supportsMultiImageModel(candidate.url, candidate.model)
            ? { ...withSize, image: [withSize.image, ...styleImages] }
            : withSize;
        return adaptImagePayload(candidate.url, candidate.model, withMulti).body;
      };
      const call = async (candidate: Candidate, payload: Dict) => {
        const start = Date.now(),
          headers: Record<string, string> = {
            "Content-Type": "application/json",
            Authorization: "Bearer " + candidate.key,
            ...(candidate.url.startsWith("https://openrouter.ai/")
              ? { "X-Title": "Altera Studio" }
              : {}),
          };
        const format = candidate.jsonSchema && work.chat
          ? { response_format: responseFormat(work.chat.schema) } : {};
        const adapted = adaptPayload(candidate, payload);
        const requestPath =
          work.path === "/images/generations" && isChatImageModel(candidate.url, candidate.model)
            ? "/chat/completions"
            : work.path;
        const data = serializeRequest(requestPath, { ...adapted, ...format, model: candidate.model }, headers);
        let status = 0,
          raw: Dict = {};
        let classified: ClassifiedUpstreamError | undefined;
        spend += candidate.units;
        try {
          const response = await transport(candidate.url + requestPath, {
            method: "POST",
            body: data,
            headers,
            redirect: "error",
            signal: AbortSignal.any([
              ctrl.signal,
              AbortSignal.timeout(work.path.startsWith("/images/") ? 150000 : 60000),
            ]),
          });
          status = response.status;
          if (response.ok) {
            raw = (await response.json()) || {};
          } else {
            const errBody = await readUpstreamErrorBody(response);
            classified = classifyUpstreamError(status, errBody, {
              provider: candidate.provider,
              model: candidate.model,
            });
            console.warn(
              `[platform] upstream failed: provider=${candidate.provider} model=${candidate.model} status=${status} kind=${classified.kind}${classified.code ? ` code=${classified.code}` : ""}`,
            );
          }
          let invalidSchema = false;
          const result = output(raw, work.chat, (reason) => {
            invalidSchema = true;
            try {
              getMetrics().record({
                sessionId: "server",
                event: "generate_fail",
                reason: `schema:${reason}`,
                meta: { task, model: candidate.model },
              });
            } catch {
              // Observability must never fail the main request
            }
          });
          if (task === "vision" && !result) {
            const stage = classified ? "upstream" : invalidSchema ? "schema" : "content";
            console.warn(`[vision] job=${id} model=${candidate.model} stage=${stage} status=${status} ms=${Date.now() - start}`);
          }
          return { result, status, classified, model: candidate.model, units: candidate.units };
        } catch (error) {
          if (task === "vision") {
            const stage = ctrl.signal.aborted ? "cancelled" : status ? "decode" : "transport";
            console.warn(`[vision] job=${id} model=${candidate.model} stage=${stage} status=${status} ms=${Date.now() - start}`);
          }
          throw error;
        } finally {
          await budget.attempt(
            record,
            candidate.model,
            candidate.units,
            Date.now() - start,
            status,
            raw.usage as { prompt_tokens?: number; completion_tokens?: number },
          );
        }
      };
      let finished = false;
      try {
        // Cap simultaneous upstream image requests (pool of 3) so 6-12 direction batches don't trip provider QPS 429s.
        const poolLimit = work.path.startsWith("/images/") ? 3 : work.bodies.length;
        const answers: Array<
          | { value: NonNullable<ReturnType<typeof output>>; model: string; units: number; error?: undefined }
          | { error: string; value?: undefined }
        > = new Array(work.bodies.length);
        let nextIndex = 0;
        const worker = async () => {
          while (nextIndex < work.bodies.length) {
            const idx = nextIndex++;
            const payload = work.bodies[idx]!;
            try {
              let itemUsedBackup = false;
              let answer = await call(routed.primary, payload);
              // Only fall back on definitive pre-execution rejections (zero billing: 429/404/401/402/503).
              // Never re-submit 500s, timeouts, or ambiguous failures.
              if (!ctrl.signal.aborted && answer.classified?.safeToFallback && routed.backup) {
                usedBackup = true;
                itemUsedBackup = true;
                answer = await call(routed.backup, payload);
              }
              let placeholderErr = answer.result
                ? detectPlaceholderImagePayload(answer.result)
                : null;
              if (!ctrl.signal.aborted && placeholderErr && routed.backup && !itemUsedBackup) {
                usedBackup = true;
                itemUsedBackup = true;
                answer = await call(routed.backup, payload);
                placeholderErr = answer.result
                  ? detectPlaceholderImagePayload(answer.result)
                  : null;
              }
              if (answer.result && !placeholderErr) {
                answers[idx] = { value: answer.result, model: answer.model, units: answer.units };
              } else {
                answers[idx] = {
                  error:
                    placeholderErr ??
                    answer.classified?.userMessage ??
                    (answer.status === 429
                      ? "服务繁忙，请稍后再试"
                      : answer.status >= 400
                        ? "模型请求未完成（" + answer.status + "）"
                        : "模型返回内容无效"),
                };
              }
            } catch {
              answers[idx] = { error: "模型连接中断，未自动重发" };
            }
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(poolLimit, work.bodies.length) }, () => worker()),
        );
        const seen = new Set<string>();
        if (typeof body.image === "string") seen.add(imageIdentity(body.image));
        const originalSize = body.preserveAspect === true && typeof body.image === "string"
          ? imageDataUrlDimensions(body.image) : null;
        let clarification: string | undefined;
        const items = answers.map((answer) => {
          if (!answer.value) return { error: answer.error };
          // A follow-up question is not a completed workflow. Record the provider attempt,
          // release the reservation, and only send a locally authored question to the client.
          if (workflow && "choices" in answer.value && answer.value.choices) {
            const { workflow: validated } = JSON.parse(answer.value.choices[0]!.message.content);
            if (validated.clarify) {
              clarification = workflowClarification(validated.clarify);
              return { error: clarification };
            }
          }
          if ("data" in answer.value && answer.value.data) {
            const file = answer.value.data[0]!;
            const token = "url" in file ? imageIdentity(file.url) : imageIdentity(file.b64_json, true);
            if (seen.has(token))
              return { error: "结果与原图或其他方向重复" };
            seen.add(token);
            if (originalSize && "b64_json" in file) {
              const returnedSize = imageDataUrlDimensions(decodeBase64DataUrl(file.b64_json));
              if (returnedSize && Math.abs((returnedSize[0] / returnedSize[1]) /
                  (originalSize[0] / originalSize[1]) - 1) > 0.015)
                return { error: "模型未保留原图比例，已拒绝套用" };
            }
          }
          names.add(answer.model);
          charge += answer.units;
          successful++;
          return answer.value;
        });
        const state = ctrl.signal.aborted
          ? "cancelled"
          : successful === count
            ? "ready"
            : successful
              ? "partial"
              : "failed";
        const model =
          [...names].join(" · ") ||
          (usedBackup ? routed.backup?.model : undefined) ||
          routed.primary.model;
        const cappedCharge = Math.min(record.units, charge);
        const persistedResult = successful
          ? { requestId: id, items, model, backup: usedBackup }
          : undefined;
        await budget.finish(
          record,
          state,
          ctrl.signal.aborted ? 0 : cappedCharge,
          spend,
          model,
          usedBackup,
          persistedResult,
        );
        finished = true;
        void tracer.recordGeneration({
          requestId: id,
          userId: user,
          name: `altera.exploration.${task}`,
          task,
          quality,
          model,
          backup: usedBackup,
          status: state,
          latencyMs: Date.now() - runStart,
          units: ctrl.signal.aborted ? 0 : cappedCharge,
          input: { task, count, intent: body.intent, hasImage: Boolean(body.image) },
          output: { successful, count },
          error: !successful ? (items[0] as { error?: string })?.error ?? "没有有效结果" : undefined,
        });
        if (!successful)
          return send(clarification ? 422 : 502, {
            error: (items[0] as { error?: string })?.error ?? "没有有效结果",
            requestId: id,
          });
        send(200, {
          requestId: id,
          items,
          model,
          backup: usedBackup,
          usage: await budget.usage(user, Date.now(), tierId),
        });
      } finally {
        if (!finished) await budget.finish(record, "failed", 0, spend, record.model, usedBackup);
      }
    } catch (error) {
      if (error instanceof Rejected)
        return send(error.status, { error: error.message, shortfall: error.shortfall });
      const err = error instanceof Error ? error : new Error(String(error));
      console.error(
        JSON.stringify({
          level: "error",
          event: "platform_unhandled_error",
          time: new Date().toISOString(),
          method: req.method,
          path: (req.url || "").split("?")[0],
          message: err.message,
        }),
      );
      send(500, { error: "平台服务暂不可用，请稍后重试" });
    }
  };
}
