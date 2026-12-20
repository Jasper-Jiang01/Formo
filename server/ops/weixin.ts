// Text-only iLink transport, interoperating with Tencent/openclaw-weixin.
// No inbound HTTP port, group handling, downloads or remote tool execution.
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const base = "https://ilinkai.weixin.qq.com";
export interface Identity {
  origin: string;
  token: string;
  owner: string;
  bot: string;
}
export interface Inbox {
  cursor: string;
  context: string;
  seen: string[];
}
interface Incoming {
  from_user_id?: string;
  to_user_id?: string;
  message_type?: number;
  group_id?: string;
  message_id?: string;
  context_token?: string;
  client_id?: string;
  item_list?: { type: number; text_item?: { text?: string } }[];
}
interface Result {
  ret?: number;
  errcode?: number;
  msgs?: Incoming[];
  get_updates_buf?: string;
  status?: string;
  qrcode?: string;
  qrcode_img_content?: string;
  redirect_host?: string;
  ilink_user_id?: string;
  ilink_bot_id?: string;
  baseurl?: string;
  bot_token?: string;
  message_id?: string;
}

export class WeixinError extends Error {}
export class SessionExpired extends WeixinError {}

function trustedOrigin(raw: string) {
  const u = new URL(raw);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    !/^(?:[a-z0-9-]+\.)+weixin\.qq\.com$/.test(u.hostname)
  )
    throw new WeixinError("微信服务地址无效");
  return u.origin;
}

async function request(
  transport: typeof fetch,
  origin: string,
  path: string,
  body?: object,
  token?: string,
): Promise<Result> {
  const headers: Record<string, string> = {
    "iLink-App-Id": "bot",
    "iLink-App-ClientVersion": String(3 << 16),
    "Content-Type": "application/json",
    AuthorizationType: "ilink_bot_token",
    "X-WECHAT-UIN": Buffer.from(String(randomBytes(4).readUInt32BE())).toString("base64"),
  };
  if (token) headers.Authorization = "Bearer " + token;
  const res = await transport(trustedOrigin(origin) + "/ilink/bot/" + path, {
    headers,
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(path === "sendmessage" ? 12000 : 40000),
    redirect: "error",
  });
  if (!res.ok) throw new WeixinError("微信接口返回 HTTP " + res.status);
  // Node 22+ supplies context.source for lossless uint64 IDs.
  const out: Result = JSON.parse(await res.text(), (key, value, ctx?: { source?: string }) =>
    key === "message_id" && typeof value === "number" ? (ctx?.source ?? String(value)) : value,
  );
  if (out.errcode === -14 || out.ret === -14)
    throw new SessionExpired("微信登录已过期，请重新绑定");
  if ((out.ret ?? 0) !== 0 || (out.errcode ?? 0) !== 0)
    throw new WeixinError("微信接口错误码 " + (out.errcode || out.ret));
  return out;
}

export async function login(
  show: (url: string) => void,
  readPin: () => Promise<string>,
  transport = fetch,
) {
  const qr = await request(transport, base, "get_bot_qrcode?bot_type=3", { local_token_list: [] });
  if (!qr.qrcode || !qr.qrcode_img_content) throw new WeixinError("未获取到微信二维码");
  show(qr.qrcode_img_content);
  let origin = base,
    pin = "";
  const end = Date.now() + 300_000;
  while (Date.now() < end) {
    const params = new URLSearchParams({ qrcode: qr.qrcode });
    if (pin) params.set("verify_code", pin);
    let check: Result;
    try {
      check = await request(transport, origin, "get_qrcode_status?" + params);
    } catch (err) {
      if (err instanceof Error && err.name === "TimeoutError") continue;
      throw err;
    }
    if (check.status === "confirmed") {
      if (!check.ilink_user_id || !check.ilink_bot_id || !check.bot_token)
        throw new WeixinError("未能核实微信绑定者，已拒绝接入。");
      return {
        origin: trustedOrigin(check.baseurl || origin),
        token: check.bot_token,
        owner: check.ilink_user_id,
        bot: check.ilink_bot_id,
      };
    }
    if (check.status === "scaned_but_redirect" && check.redirect_host)
      origin = trustedOrigin("https://" + check.redirect_host);
    else if (check.status?.includes("need_verifycode")) pin = (await readPin()).trim();
    else if (check.status === "binded_redirect")
      throw new WeixinError("此微信已经绑定其他助手，未覆盖现有绑定。");
    else if (check.status !== "wait" && check.status !== "scaned") break;
    await delay(1000);
  }
  throw new WeixinError("二维码已过期或绑定未完成，请重新启动扫码。");
}

const base_info = { channel_version: "3.0.0", bot_agent: "FormoOps/1.0" };
export function client(identity: Identity, transport = fetch) {
  const { origin, owner, token } = identity;
  if (!token || !owner || !identity.bot) throw new WeixinError("微信绑定信息缺失");
  return {
    async poll(cursor: string) {
      return request(
        transport,
        origin,
        "getupdates",
        { get_updates_buf: cursor, base_info },
        token,
      );
    },
    async send(context: string, text: string, id: string = randomUUID()) {
      if (!context) throw new WeixinError("请先给助手发送一条微信消息");
      const result = await request(
        transport,
        origin,
        "sendmessage",
        {
          base_info,
          msg: {
            from_user_id: "",
            to_user_id: owner,
            client_id: id,
            message_type: 2,
            message_state: 2,
            context_token: context,
            item_list: [{ type: 1, text_item: { text } }],
          },
        },
        token,
      );
      if (result.ret !== 0 && !result.message_id) throw new WeixinError("微信未确认收件");
    },
  };
}

export function receive(identity: Identity, inbox: Inbox, msg: Incoming) {
  if (
    !identity.owner ||
    msg.from_user_id !== identity.owner ||
    msg.group_id ||
    msg.message_type !== 1 ||
    (msg.to_user_id && msg.to_user_id !== identity.bot) ||
    !msg.context_token
  )
    return;
  const id = msg.message_id || msg.client_id;
  if (!id || inbox.seen.includes(id)) return;
  inbox.seen = [...inbox.seen.slice(-255), id];
  inbox.context = msg.context_token;
  const text = msg.item_list?.find((it) => it.type === 1)?.text_item?.text;
  return typeof text === "string" ? text.trim() : "";
}
