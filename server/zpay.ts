import { createHash, timingSafeEqual } from "node:crypto";
import type { PaymentChannel } from "../src/core/platform.ts";

export interface ZpayConfig {
  pid: string;
  pkey: string;
  apiBase: string;
  notifyBaseUrl?: string;
  channels: PaymentChannel[];
}

export interface ZpayOrderResponse {
  tradeNo?: string;
  payUrl?: string;
  qrCode?: string;
  qrImage?: string;
}

export function parseZpayConfig(env: Record<string, string>): ZpayConfig | undefined {
  const pid = env.ZPAY_PID?.trim();
  const pkey = env.ZPAY_PKEY?.trim();
  if (!pid || !pkey) return undefined;
  const apiBase = (env.ZPAY_API_BASE?.trim() || "https://zpayz.cn").replace(/\/+$/, "");
  const notifyBaseUrl = env.ZPAY_NOTIFY_BASE_URL?.trim()?.replace(/\/+$/, "") || undefined;
  const rawChannels = (env.ZPAY_CHANNELS || "alipay,wxpay")
    .split(",")
    .map((c) => c.trim().toLowerCase())
    .filter((c): c is PaymentChannel => c === "alipay" || c === "wxpay");
  const channels: PaymentChannel[] = rawChannels.length
    ? Array.from(new Set(rawChannels))
    : ["alipay", "wxpay"];
  return { pid, pkey, apiBase, notifyBaseUrl, channels };
}

/**
 * Standard Epay/Zpay MD5 signing rule:
 * 1. Exclude `sign`, `sign_type`, and empty values.
 * 2. Sort remaining keys by ASCII ascending order.
 * 3. Concatenate as `k=v&k2=v2` (raw values, no URL encoding) + merchant key.
 * 4. Compute 32-char lowercase hex MD5.
 */
export function signZpayParams(
  params: Record<string, string | number | undefined | null>,
  pkey: string,
): string {
  const keys = Object.keys(params)
    .filter((k) => {
      if (k === "sign" || k === "sign_type") return false;
      const v = params[k];
      return v !== undefined && v !== null && String(v) !== "";
    })
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const query = keys.map((k) => `${k}=${String(params[k])}`).join("&");
  return createHash("md5")
    .update(query + pkey, "utf8")
    .digest("hex");
}

export function verifyZpaySign(
  params: Record<string, string | number | undefined | null>,
  pkey: string,
): boolean {
  const incoming = typeof params.sign === "string" ? params.sign.trim().toLowerCase() : "";
  if (!/^[a-f0-9]{32}$/.test(incoming)) return false;
  const expected = signZpayParams(params, pkey);
  return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(incoming, "utf8"));
}

export function parseMoneyToCents(raw: string | number | undefined | null): number {
  const str = String(raw ?? "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(str)) return -1;
  const [yuan, dec = ""] = str.split(".");
  return Number(yuan) * 100 + Number(dec.padEnd(2, "0"));
}

export class ZpayOrderRejected extends Error {}

export async function createZpayOrder(
  config: ZpayConfig,
  params: {
    outTradeNo: string;
    channel: PaymentChannel;
    name: string;
    moneyYuan: number;
    notifyUrl: string;
    returnUrl: string;
    clientIp: string;
  },
  transport: typeof fetch = fetch,
): Promise<ZpayOrderResponse> {
  const payload: Record<string, string> = {
    pid: config.pid,
    type: params.channel,
    out_trade_no: params.outTradeNo,
    notify_url: params.notifyUrl,
    return_url: params.returnUrl,
    name: params.name,
    money: params.moneyYuan.toFixed(2),
    clientip: params.clientIp || "127.0.0.1",
  };
  payload.sign = signZpayParams(payload, config.pkey);
  payload.sign_type = "MD5";

  const form = new URLSearchParams(payload);
  const response = await transport(`${config.apiBase}/mapi.php`, {
    method: "POST",
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  if (!response.ok) {
    throw new Error(`支付网关请求失败（HTTP ${response.status}）`);
  }
  const data = (await response.json()) as Record<string, unknown>;
  if (Number(data.code) !== 1) {
    const msg = typeof data.msg === "string" && data.msg.trim() ? data.msg.trim() : "创建支付订单失败";
    if (data.code != null) throw new ZpayOrderRejected(msg);
    throw new Error("支付网关响应异常");
  }
  const payUrl =
    (typeof data.payurl === "string" && data.payurl.trim()) ||
    (typeof data.payurl2 === "string" && data.payurl2.trim()) ||
    undefined;
  const qrCode = typeof data.qrcode === "string" && data.qrcode.trim() ? data.qrcode.trim() : undefined;
  const qrImage = typeof data.img === "string" && data.img.trim() ? data.img.trim() : undefined;
  const tradeNo = typeof data.trade_no === "string" && data.trade_no.trim() ? data.trade_no.trim() : undefined;
  if (!payUrl && !qrCode && !qrImage) {
    throw new Error("支付网关未返回收款链接或二维码");
  }
  return { tradeNo, payUrl, qrCode, qrImage };
}
