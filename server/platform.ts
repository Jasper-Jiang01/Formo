import { ShareRepository } from "./shares.ts";
import { prepareChat, responseFormat, validatedContent, type ChatPlan } from "./prompts/v1.ts";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { RequestListener } from "node:http";
import { qualityNames, type CloudTask, type EditIntent, type Quality } from "../src/core/platform.ts";
import {
  parseSubscriptionTier,
  SUBSCRIPTION_TIERS,
  tierAllowsQuality,
} from "../src/core/subscriptions.ts";
import {
  adaptChatPayload,
  adaptImagePayload,
  arkOriginalSize,
  buildOpenRouterImagePayload,
  extractOpenRouterImage,
  isOpenRouterImageEndpoint,
  pngDataUrlDimensions,
  supportsMultiImageModel,
} from "../src/core/ai/providerAdapters.ts";
import { buildCatalog, preferCandidateForIntent, type Candidate } from "./catalog.ts";
import { Budget, Rejected, type Reservation } from "./budget.ts";
import { createOidcVerifier, extractBearerToken, type OidcVerifier } from "./auth.ts";
import { MemoryShareStore, type BudgetRepository, type ShareStore } from "./storage.ts";
import { serializeRequest } from "./requestBody.ts";
import { runDesignHarness, type DesignHarnessInput } from "./harness/designAgent.ts";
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
  valid(task === "generate" ? !image : png(image), "请提交有效主图");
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
      prompts.length <= 4 &&
      prompts.every((p) => isText(p, 6000)),
  );
  valid(new Set(prompts).size === prompts.length, "请勿提交相同方向");
  const extraStyles = Array.isArray(styleImages) && styleImages.length ? styleImages : undefined;
  const bodies: Dict[] = prompts.map((prompt) => {
    const forbidText = /Do not add any text/.test(String(prompt));
    return {
      prompt,
      ...(image ? { image } : {}),
      ...(extraStyles ? { styleImages: extraStyles } : {}),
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
function output(raw: Dict, chat?: ChatPlan) {
  if (chat) {
    const content = (raw.choices as { message?: { content?: string } }[])?.[0]?.message?.content;
    if (!isText(content, 40000)) return;
    const checked = validatedContent(chat, content);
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
function storagePath() {
  const dir = path.resolve("runtime");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return path.join(dir, "altera-usage.sqlite");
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
  } = {},
): RequestListener {
  const { catalog, plans } = buildCatalog(env);
  const tierId = parseSubscriptionTier(env.ALTERA_DEFAULT_TIER);
  const authRequired = env.ALTERA_AUTH_REQUIRED === "1";
  const tierMeta = tierId
    ? {
        id: tierId,
        label: SUBSCRIPTION_TIERS[tierId].label,
        allowedQualities: SUBSCRIPTION_TIERS[tierId].allowedQualities,
      }
    : undefined;
  const transport = options.transport ?? fetch;
  const oidcVerifier =
    options.oidcVerifier !== undefined ? options.oidcVerifier : createOidcVerifier(env, transport);
  let tracker: BudgetRepository | undefined = options.budget;
  let shares: ShareRepository | undefined = options.shareStore
    ? new ShareRepository(options.shareStore)
    : undefined;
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
      const host = req.headers.host || "";
      if (
        (req.headers.origin &&
          !["http://" + host, "https://" + host].includes(req.headers.origin)) ||
        (post &&
          (!req.headers.origin || !req.headers["content-type"]?.startsWith("application/json")))
      )
        throw new Rejected(403, "请从画布发起请求");
      const sharing = url === "/shares" || url.startsWith("/shares/");
      if (!plans.size && !sharing) {
        const usage = { limit: 0, available: 0, held: 0, resetsAt: "", recent: [] };
        if (!post && url === "/capabilities") return send(200, { catalog, usage, maxTask: 0 });
        if (!post && url === "/usage") return send(200, usage);
        throw new Rejected(503, "平台模型尚未接入，可继续在本机编辑");
      }
      const budget = (tracker ??= new Budget(options.file ?? storagePath(), env));
      const bearer = extractBearerToken(req.headers.authorization);
      let user: string;
      let cookie: string | undefined;
      let authenticated = false;
      if (bearer) {
        if (!oidcVerifier) {
          throw new Rejected(503, "服务端尚未配置 OIDC 验签参数 (AUTHING_ISSUER)");
        }
        try {
          const verified = await oidcVerifier.verifyBearer(bearer);
          user = `oidc:${verified.sub}`;
          authenticated = true;
        } catch (err) {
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
      }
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
            usage: await budget.usage(user),
            maxTask: budget.maxTask,
            agentPlan: env.ALTERA_AGENT_HARNESS !== "0",
            authRequired,
            authenticated,
            ...(tierMeta ? { tier: tierMeta } : {}),
          });
        if (url === "/usage") return send(200, await budget.usage(user));
        const id = url.match(/^\/explorations\/([\da-f-]{36})$/i)?.[1];
        const row = id && (await budget.status(user, id));
        if (!row) throw new Rejected(404, "没有找到该任务");
        return send(200, row);
      }
      if (authRequired && !authenticated) {
        throw new Rejected(401, "请先登录后使用云端 AI 服务");
      }
      if (!authenticated && cookie) throw new Rejected(401, "试用会话已过期，请刷新后重试");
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
        const { requestId: id, version, quality, input } = agentReq;
        const plan = plans.get(version);
        if (
          !plan ||
          !Object.hasOwn(catalog, quality) ||
          catalog[quality].plan?.version !== version
        )
          throw new Rejected(409, "平台能力已变化，请刷新后重试");
        if (!tierAllowsQuality(tierId, quality)) {
          throw new Rejected(
            403,
            `当前订阅方案（${tierMeta?.label ?? "免费体验"}）暂不支持「${qualityNames[quality]}」档位，请升级订阅或切换为可用档位`,
          );
        }
        const maxSteps = Math.min(5, Math.max(1, Math.round(input.maxSteps ?? 3)));
        const maxUnits = plan.offer.units * maxSteps;
        const record: Reservation = {
          id,
          user,
          task: "plan",
          hash: createHash("sha256").update(agentBytes).digest("hex"),
          units: maxUnits,
          upper: maxUnits,
          model: plan.primary.model,
        };
        await budget.reserve(record);
        const ctrl = new AbortController();
        res.once("close", () => ctrl.abort());
        let finished = false;
        let spend = 0;
        try {
          const result = await runDesignHarness({
            candidate: plan.primary,
            input: { ...input, maxSteps },
            signal: ctrl.signal,
            streamFn: options.agentStreamFn,
          });
          spend = Math.min(maxUnits, Math.max(1, result.turns) * plan.primary.units);
          const charge = ctrl.signal.aborted ? 0 : spend;
          await budget.finish(
            record,
            ctrl.signal.aborted ? "cancelled" : "ready",
            charge,
            spend,
            plan.primary.model,
            false,
          );
          finished = true;
          return send(200, {
            requestId: id,
            result,
            usage: await budget.usage(user),
          });
        } catch (err) {
          await budget.finish(record, "failed", 0, spend, plan.primary.model, false);
          finished = true;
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
          `当前订阅方案（${tierMeta?.label ?? "免费体验"}）暂不支持「${qualityNames[quality]}」档位，请升级订阅或切换为可用档位`,
        );
      }
      const work = prepare(task, body, quality);
      const count = work.bodies.length;
      const record: Reservation = {
        id,
        user,
        task,
        hash: createHash("sha256").update(bytes).digest("hex"),
        units: count * plan.offer.units,
        upper: count * (plan.primary.units + (plan.backup?.units ?? 0)),
        model: plan.primary.model,
      };
      await budget.reserve(record);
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
        if (isOpenRouterImageEndpoint(candidate.url)) {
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
            ? pngDataUrlDimensions(rest.image)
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
          work.path === "/images/generations" && isOpenRouterImageEndpoint(candidate.url)
            ? "/chat/completions"
            : work.path;
        const data = serializeRequest(requestPath, { ...adapted, ...format, model: candidate.model }, headers);
        let status = 0,
          raw: Dict = {};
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
          if (response.ok) raw = (await response.json()) || {};
          else await response.body?.cancel();
          const result = output(raw, work.chat);
          return { result, status, model: candidate.model, units: candidate.units };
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
        const routed =
          task === "edit"
            ? preferCandidateForIntent(plan, quality, body.intent as EditIntent | undefined)
            : { primary: plan.primary, backup: plan.backup };
        const answers = await Promise.all(
          work.bodies.map(async (payload) => {
            try {
              let answer = await call(routed.primary, payload);
              // A rate rejection is definitive. Never re-submit timeouts or ambiguous failures.
              if (!ctrl.signal.aborted && answer.status === 429 && routed.backup) {
                usedBackup = true;
                answer = await call(routed.backup, payload);
              }
              if (answer.result)
                return { value: answer.result, model: answer.model, units: answer.units };
              return {
                error:
                  answer.status === 429
                    ? "服务繁忙，请稍后再试"
                    : answer.status >= 400
                      ? "模型请求未完成（" + answer.status + "）"
                      : "模型返回内容无效",
              };
            } catch {
              return { error: "模型连接中断，未自动重发" };
            }
          }),
        );
        const seen = new Set<string>();
        const items = answers.map((answer) => {
          if (!answer.value) return { error: answer.error };
          if ("data" in answer.value && answer.value.data) {
            const file = answer.value.data[0]!;
            const token = "url" in file ? file.url : file.b64_json;
            if (seen.has(token) || body.image === "data:image/png;base64," + token)
              return { error: "结果与原图或其他方向重复" };
            seen.add(token);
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
          (usedBackup ? plan.backup?.model : undefined) ||
          plan.primary.model;
        await budget.finish(record, state, ctrl.signal.aborted ? 0 : charge, spend, model, usedBackup);
        finished = true;
        if (!successful)
          return send(502, {
            error: (items[0] as { error?: string })?.error ?? "没有有效结果",
            requestId: id,
          });
        send(200, {
          requestId: id,
          items,
          model,
          backup: usedBackup,
          usage: await budget.usage(user),
        });
      } finally {
        if (!finished) await budget.finish(record, "failed", 0, spend, record.model, usedBackup);
      }
    } catch (error) {
      if (error instanceof Rejected) return send(error.status, { error: error.message });
      send(500, { error: "平台服务暂不可用，请稍后重试" });
    }
  };
}
