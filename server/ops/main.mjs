import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";
import qr from "qrcode-terminal";
import { createChat, planModel } from "./chat.ts";
import { DAY, probe, report, snapshot } from "./report.ts";
import { createBilling, fileCredentials } from "./billing.ts";
import { morning } from "./brief.ts";
import { flush, initialWatch, inspect, inspectFunds } from "./watch.ts";
import { client, login, receive, SessionExpired, WeixinError } from "./weixin.ts";

const env = process.env;
const billing = createBilling(() => fileCredentials(env.FORMO_OPS_BILLING_FILE));
const command = process.argv[2] || "start";
const origin = env.FORMO_OPS_ORIGIN || "http://127.0.0.1:5179";
const dir = path.resolve(env.FORMO_OPS_STATE || "runtime/formo-ops");
const stateFile = path.join(dir, "private.json");
const hour = Number(env.FORMO_OPS_REPORT_HOUR ?? 9);
const message = (e) => (e instanceof WeixinError ? e.message : "连接异常或本地配置不可用");
let lock;

async function bind() {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new WeixinError("请从交互终端运行 npm run ops -- login，二维码不会写入服务日志。");
  console.log("仅限管理员本人扫码。请勿转发登录二维码，切勿将 PIN 发给任何人。");
  return login(
    (url) => qr.generate(url, { small: true }),
    async () => {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        return await rl.question("请在本机输入微信显示的 PIN > ");
      } finally {
        rl.close();
      }
    },
  );
}

async function main() {
  if (!["start", "login", "check", "report"].includes(command))
    throw new WeixinError("支持 start、login、check、report");
  if (!Number.isInteger(hour) || hour < 0 || hour > 23)
    throw new WeixinError("请用 0 至 23 配置北京时间日报整点");
  if (command === "check" || command === "report") {
    const health = await probe(origin);
    const data = snapshot(env);
    console.log(report(data, health));
    if (command === "report") console.log(await billing.summary(Date.now()));
    console.log("AI 对话配置 · " + (planModel(env)?.provider || "未配置") + "（未请求模型）");
    console.log(existsSync(stateFile) ? "已存储微信绑定，需在微信验证收发" : "微信尚未绑定");
    if (command === "check" && (data.error || !health.startsWith("正常"))) process.exitCode = 1;
    return;
  }
  process.umask(0o077);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  lock = new DatabaseSync(path.join(dir, "instance.sqlite"));
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch {
    throw new WeixinError("已有运维助手运行，或状态目录不可写。");
  }
  let state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : undefined;
  const save = () => {
    const temp = stateFile + ".tmp";
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
    renameSync(temp, stateFile);
  };
  if (command === "login" || !state) {
    const identity = await bind();
    if (state && state.identity.owner !== identity.owner)
      throw new WeixinError("绑定者与原管理员不符，未更换身份。");
    state = {
      identity,
      inbox: { cursor: "", context: "", seen: state?.inbox.seen ?? [] },
      watch: state?.watch ?? initialWatch(),
      quota: state?.quota ?? { day: "", used: 0 },
    };
    save();
    console.log("已绑定。请在微信 ClawBot 中发送「帮助」建立会话。");
    if (command === "login") return;
  }
  const { identity, inbox, watch, quota } = state;
  const channel = client(identity);
  const chat = createChat(env, quota, save, fetch, billing);
  let nextBalance = 0;
  let nextCheck = 0,
    retryAt = 0,
    errors = 0;
  console.log(`Formo 只读巡检已启动，日报时间为北京 ${hour} 点。请在微信发送「帮助」。`);
  // Run monitoring separately from long polls; serialize outbound traffic.
  let outbound = Promise.resolve();
  const queue = (fn) => {
    const result = outbound.then(fn);
    outbound = result.catch(() => {});
    return result;
  };
  async function deliver() {
    if (!inbox.context || !watch.pending.length || Date.now() < retryAt) return;
    try {
      await flush(watch, (text, id) => channel.send(inbox.context, text, id), save);
    } catch (err) {
      retryAt = Date.now() + 30 * 60_000;
      console.warn("主动通知未送达，已保留待补发。" + message(err));
    }
  }
  async function monitor() {
    const now = Date.now();
    if (now < nextCheck) return;
    nextCheck = now + 60_000;
    const health = await probe(origin);
    const old = watch.pending.at(-1)?.id;
    const today = snapshot(env, now);
    const due = new Date(now + 8 * 3600_000).getUTCHours() >= hour && watch.daily !== today.day;
    const fees = due ? await billing.summary(now, true) : "";
    if (now >= nextBalance) {
      nextBalance = now + 10 * 60_000;
      inspectFunds(watch, await billing.check(), now);
    }
    inspect(
      watch,
      now,
      health,
      today,
      () => snapshot(env, now - DAY),
      hour,
      (yesterday) => morning(health, today, yesterday, snapshot(env, now - 2 * DAY), fees),
    );
    if (watch.pending.at(-1)?.id !== old)
      console.log("已生成巡检通知，待发 " + watch.pending.length + " 条");
    save();
    await queue(deliver);
  }
  async function listen() {
    while (true) {
      let data;
      try {
        data = await channel.poll(inbox.cursor);
        errors = 0;
      } catch (err) {
        if (err instanceof SessionExpired) throw err;
        if (err?.name === "TimeoutError") continue;
        errors++;
        if (errors === 1 || errors % 10 === 0)
          console.warn("微信连接中断，将重试。" + message(err));
        await delay(Math.min(60, 2 ** Math.min(errors, 6)) * 1000);
        continue;
      }
      for (const item of data.msgs ?? []) {
        const text = receive(identity, inbox, item);
        if (text === undefined) continue;
        // Record receipt before any billable call. Raw chat never goes to disk.
        save();
        const answer = await chat(text, await probe(origin));
        await queue(async () => {
          try {
            await channel.send(inbox.context, answer);
            retryAt = 0;
            await deliver();
          } catch (err) {
            console.warn("本次回复未送达，请重新提问。" + message(err));
          }
        });
      }
      if (data.get_updates_buf && data.get_updates_buf !== inbox.cursor) {
        inbox.cursor = data.get_updates_buf;
        save();
      }
      if (!data.msgs?.length) await delay(500);
    }
  }
  await monitor();
  await Promise.all([
    listen(),
    (async () => {
      while (true) {
        await delay(5000);
        await monitor();
      }
    })(),
  ]);
}

main().catch((err) => {
  console.error("Formo 运维助手未能继续。" + message(err));
  process.exit(1);
});
