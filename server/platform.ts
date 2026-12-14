import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Connect } from "vite";
import { type CloudTask, type Quality } from "../src/core/platform.ts";
import { buildCatalog, type Candidate } from "./catalog.ts";
import { Budget, Rejected, type Reservation } from "./budget.ts";
import { serializeRequest } from "./requestBody.ts";
type Dict = Record<string, unknown>;
function valid(condition: unknown, message = "请求参数无效"): asserts condition {
  if (!condition) throw new Rejected(400, message);
}
const isText = (s: unknown, max: number): s is string =>
  typeof s === "string" && s.length <= max && !!s.trim();
const png = (v: unknown) => typeof v === "string" && /^data:image\/png;base64,[\w+/]+=*$/.test(v);
function prepare(task: CloudTask, input: Dict, quality: Quality) {
  valid(input && typeof input === "object" && !Array.isArray(input));
  const chat = task === "plan" || task === "vision";
  if (chat) {
    const { messages: m } = input;
    valid(
      Array.isArray(m) &&
        m.length === 2 &&
        m[0]?.role === "system" &&
        m[1]?.role === "user" &&
        isText(m[0].content, 6000),
    );
    const user = m[1].content;
    valid(
      input.max_tokens === 240
        ? task === "vision" && Array.isArray(user)
        : Number.isInteger(input.directionCount) &&
            Number(input.directionCount) >= 1 &&
            Number(input.directionCount) <= 4,
    );
    valid(
      isText(user, 12000) ||
        (task === "vision" &&
          Array.isArray(user) &&
          user.length <= 12 &&
          user.length > 1 &&
          user[0]?.type === "text" &&
          isText(user[0].text, 12000) &&
          user
            .slice(1)
            .every(
              (part) =>
                part?.type === "image_url" &&
                typeof part.image_url?.url === "string" &&
                /^data:image\/jpeg;base64,[\w+/]+=*$/.test(part.image_url.url),
            )),
    );
    const content =
      typeof user === "string"
        ? user
        : [
            { type: "text", text: user[0].text },
            ...user
              .slice(1)
              .map((part) => ({ type: "image_url", image_url: { url: part.image_url.url } })),
          ];
    const body: Dict = {
      messages: [
        { role: "system", content: m[0].content },
        { role: "user", content },
      ],
      temperature: input.max_tokens === 240 ? 0.35 : 0.65,
      max_tokens: input.max_tokens === 240 ? 240 : quality === "high" ? 1400 : 900,
    };
    return { path: "/chat/completions", bodies: [body] };
  }
  const multipart = task === "mask" || task === "extend";
  const { image, mask, image_size: size } = input;
  valid(task === "generate" ? !image : png(image), "请提交有效主图");
  valid(multipart ? png(mask) : !mask, "遮罩与任务不符");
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
  const bodies: Dict[] = prompts.map((prompt) => ({
    prompt,
    ...(image ? { image } : {}),
    ...(multipart
      ? { mask }
      : {
          negative_prompt: "text, words, letters, captions, blurry, distorted, low quality",
          ...(size ? { image_size: size } : {}),
        }),
  }));
  return { path: multipart ? "/images/edits" : "/images/generations", bodies };
}
// Only return the fields the canvas consumes. Never forward arbitrary provider errors or metadata.
function output(raw: Dict, chat: boolean, analysis: boolean, count: number) {
  if (chat) {
    const content = (raw.choices as { message?: { content?: string } }[])?.[0]?.message?.content;
    if (!isText(content, 40000)) return;
    let obj;
    try {
      obj = JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1));
    } catch {
      return;
    }
    const tags = (v: unknown) => Array.isArray(v) && v.some((t) => isText(t, 128));
    if (
      analysis
        ? !(isText(obj?.paletteName, 128) || tags(obj?.layouts) || tags(obj?.moodTags))
        : !Array.isArray(obj?.directions) ||
          obj.directions.length < count ||
          obj.directions
            .slice(0, count)
            .some(
              (d: Dict) =>
                ![d?.concept, d?.title, d?.imagePrompt, d?.rationale].some((val) =>
                  isText(val, 4000),
                ),
            )
    )
      return;
    return { choices: [{ message: { content } }] };
  }
  const image = ((raw.images ?? raw.data) as { url?: string; b64_json?: string }[])?.[0];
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
  options: { file?: string; transport?: typeof fetch } = {},
): Connect.NextHandleFunction {
  const { catalog, plans } = buildCatalog(env);
  const transport = options.transport ?? fetch;
  let tracker: Budget | undefined;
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
      if (!plans.size) {
        const usage = { limit: 0, available: 0, held: 0, resetsAt: "", recent: [] };
        if (!post && url === "/capabilities") return send(200, { catalog, usage, maxTask: 0 });
        if (!post && url === "/usage") return send(200, usage);
        throw new Rejected(503, "平台模型尚未接入，可继续在本机编辑");
      }
      const budget = (tracker ??= new Budget(options.file ?? storagePath(), env));
      const { user, cookie } = budget.session(
        req.headers.cookie?.match(/(?:^|;\s*)altera_guest=([^;]+)/)?.[1],
      );
      if (cookie) res.setHeader("Set-Cookie", cookie);
      if (!post) {
        if (url === "/capabilities")
          return send(200, { catalog, usage: budget.usage(user), maxTask: budget.maxTask });
        if (url === "/usage") return send(200, budget.usage(user));
        const id = url.match(/^\/explorations\/([\da-f-]{36})$/i)?.[1];
        const row = id && budget.status(user, id);
        if (!row) throw new Rejected(404, "没有找到该任务");
        return send(200, row);
      }
      if (cookie) throw new Rejected(401, "试用会话已过期，请刷新后重试");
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
      if (!plan || !Object.hasOwn(catalog, quality) || catalog[quality][task]?.version !== version)
        throw new Rejected(409, "平台能力已变化，请刷新后重试");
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
      budget.reserve(record);
      const ctrl = new AbortController();
      res.once("close", () => ctrl.abort());
      let spend = 0,
        successful = 0,
        charge = 0,
        usedBackup = false;
      const names = new Set<string>();
      const call = async (candidate: Candidate, payload: Dict) => {
        const start = Date.now(),
          headers: Record<string, string> = {
            "Content-Type": "application/json",
            Authorization: "Bearer " + candidate.key,
          };
        const data = serializeRequest(work.path, { ...payload, model: candidate.model }, headers);
        let status = 0,
          raw: Dict = {};
        spend += candidate.units;
        try {
          const response = await transport(candidate.url + work.path, {
            method: "POST",
            body: data,
            headers,
            redirect: "error",
            signal: AbortSignal.any([
              ctrl.signal,
              AbortSignal.timeout(work.path.startsWith("/images/") ? 115000 : 33000),
            ]),
          });
          status = response.status;
          if (response.ok) raw = (await response.json()) || {};
          else await response.body?.cancel();
          const result = output(
            raw,
            work.path === "/chat/completions",
            payload.max_tokens === 240,
            Number(body.directionCount ?? 1),
          );
          return { result, status, model: candidate.model, units: candidate.units };
        } finally {
          budget.attempt(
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
        const answers = await Promise.all(
          work.bodies.map(async (payload) => {
            try {
              let answer = await call(plan.primary, payload);
              // A rate rejection is definitive. Never re-submit timeouts or ambiguous failures.
              if (!ctrl.signal.aborted && answer.status === 429 && plan.backup) {
                usedBackup = true;
                answer = await call(plan.backup, payload);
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
        budget.finish(record, state, ctrl.signal.aborted ? 0 : charge, spend, model, usedBackup);
        finished = true;
        if (!successful)
          return send(502, {
            error: (items[0] as { error?: string })?.error ?? "没有有效结果",
            requestId: id,
          });
        send(200, { requestId: id, items, model, backup: usedBackup, usage: budget.usage(user) });
      } finally {
        if (!finished) budget.finish(record, "failed", 0, spend, record.model, usedBackup);
      }
    } catch (error) {
      if (error instanceof Rejected) return send(error.status, { error: error.message });
      send(500, { error: "平台服务暂不可用，请稍后重试" });
    }
  };
}
