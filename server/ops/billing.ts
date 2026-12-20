import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dayKey } from "../metrics.ts";
import { DAY } from "./report.ts";

export const recharge =
  "火山引擎官方充值入口\nhttps://console.volcengine.com/finance/fund/recharge";
export const lowBalance = 20;
const host = "billing.volcengineapi.com";
type Credentials = { ak: string; sk: string };
type Action = "QueryBalanceAcct" | "ListBillDetail";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const sign = (key: string | Buffer, s: string) => createHmac("sha256", key).update(s).digest();

// Only two fixed read operations. Never forward authorization on redirects.
async function request(
  keys: Credentials,
  action: Action,
  transport: typeof fetch,
  payload?: object,
) {
  const query = `Action=${action}&Version=2022-01-01`;
  const timestamp = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = timestamp.slice(0, 8);
  const scope = `${date}/cn-beijing/billing/request`;
  const body = payload ? JSON.stringify(payload) : undefined;
  const method = payload ? "POST" : "GET";
  const headers = {
    "content-type": "application/json",
    host,
    "x-content-sha256": hash(body ?? ""),
    "x-date": timestamp,
  };
  const names = Object.keys(headers).join(";");
  const canonical = Object.entries(headers)
    .map(([k, v]) => k + ":" + v + "\n")
    .join("");
  const input = [method, "/", query, canonical, names, headers["x-content-sha256"]].join("\n");
  const key = sign(sign(sign(sign(keys.sk, date), "cn-beijing"), "billing"), "request");
  const signature = sign(key, ["HMAC-SHA256", timestamp, scope, hash(input)].join("\n")).toString(
    "hex",
  );
  const authorization = `HMAC-SHA256 Credential=${keys.ak}/${scope}, SignedHeaders=${names}, Signature=${signature}`;
  const res = await transport(`https://${host}/?${query}`, {
    method,
    headers: { ...headers, authorization },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) throw Error("费用查询失败");
  const data = await res.json();
  if (data.ResponseMetadata?.Error || !data.Result) throw Error("费用中心未返回结果");
  return data.Result;
}

// Sum decimal amounts before rounding for display. Never coerce missing rows to zero.
function amount(value: unknown) {
  if (
    !/^-?\d{1,12}(\.\d{1,12})?$/.test(String(value)) ||
    !["number", "string"].includes(typeof value)
  )
    throw Error("金额无效");
  const [whole, frac = ""] = String(value).split(".");
  return BigInt(whole + frac.padEnd(12, "0"));
}
const scale = 10n ** 12n;
function yuan(value: bigint) {
  const cents = ((value < 0n ? -value : value) * 100n + scale / 2n) / scale;
  return `${value < 0n && cents ? "-" : ""}¥${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}
async function charges(keys: Credentials, period: string, transport: typeof fetch) {
  const days = new Map<string, bigint>();
  let total = 0n,
    images = 0n,
    plan = 0n;
  for (let offset = 0; offset < 3000; offset += 300) {
    const { List, Total } = await request(keys, "ListBillDetail", transport, {
      BillPeriod: period,
      GroupTerm: 2,
      GroupPeriod: 1,
      NeedRecordNum: 1,
      Limit: 300,
      Offset: offset,
    });
    if (
      !Array.isArray(List) ||
      !Number.isSafeInteger(Total) ||
      List.length !== Math.min(300, Total - offset)
    )
      throw Error("账单不完整");
    for (const row of List) {
      const day = String(row.ExpenseDate);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        !day.startsWith(period + "-") ||
        (row.Currency && row.Currency !== "CNY")
      )
        throw Error("账单口径不符");
      const cost = amount(row.PayableAmount);
      days.set(day, (days.get(day) ?? 0n) + cost);
      total += cost;
      if (/豆包图片生成大模型|豆包图像创作模型/.test(row.ProductZh)) images += cost;
      if (/火山方舟订阅套餐/.test(row.ProductZh)) plan += cost;
    }
    if (offset + List.length === Total) return { days, total, images, plan };
  }
  throw Error("账单过长");
}
export function fileCredentials(file: string | undefined) {
  if (!file) return;
  try {
    const [ak, sk] = readFileSync(file, "utf8").trim().split(/\r?\n/);
    if (!ak || !sk) throw Error("凭证不完整");
    return { ak, sk };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    return;
  }
}

export function createBilling(read: () => Credentials | undefined, transport = fetch) {
  async function balance(keys: Credentials) {
    const result = await request(keys, "QueryBalanceAcct", transport);
    if (result.Currency && result.Currency !== "CNY") throw Error("余额币种不符");
    const available = amount(result.AvailableBalance);
    return { display: yuan(available), low: available <= BigInt(lowBalance) * scale };
  }
  return {
    async check() {
      try {
        const keys = read();
        return keys ? await balance(keys) : undefined;
      } catch {
        return null;
      }
    },
    async summary(now: number, prior = false, link = false) {
      const lines = ["火山引擎 · 全账号费用"];
      const day = dayKey(prior ? now - DAY : now);
      const month = dayKey(now).slice(0, 7);
      let keys;
      try {
        keys = read();
      } catch {
        return "费用凭证无法读取。\n" + recharge;
      }
      if (!keys) return "火山引擎账单和余额尚未授权。\n" + recharge;
      const current = charges(keys, month, transport).catch(() => null);
      const [funds, bill, daily] = await Promise.all([
        balance(keys).catch(() => null),
        current,
        day.startsWith(month)
          ? current
          : charges(keys, day.slice(0, 7), transport).catch(() => null),
      ]);
      const cost = daily?.days.get(day);
      lines.push(
        day + " 应付 " + (!daily ? "查询失败" : cost === undefined ? "暂无出账记录" : yuan(cost)),
      );
      lines.push(
        "本月已出账应付 " + (!bill ? "查询失败" : bill.days.size ? yuan(bill.total) : "暂无记录"),
      );
      if (bill?.images) lines.push("其中豆包图像 " + yuan(bill.images));
      if (bill?.plan) lines.push("其中方舟订阅 " + yuan(bill.plan));
      lines.push(
        funds
          ? `当前可用余额 ${funds.display}${funds.low ? "（余额偏低）" : ""}`
          : "余额查询失败，请检查费用只读权限或网络。",
      );
      lines.push("含其他项目，出账可能延迟。不含腾讯云费用。");
      if (link || funds?.low) lines.push(recharge);
      return lines.join("\n");
    },
  };
}
