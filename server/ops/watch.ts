import { randomUUID } from "node:crypto";
import { lowBalance, recharge } from "./billing.ts";
import { report, type Snapshot } from "./report.ts";

export interface Watch {
  offline: number;
  unreadable: number;
  outage: boolean;
  dataAlert: boolean;
  spike: boolean;
  warned: string;
  daily: string;
  low?: boolean;
  billingErrors?: number;
  pending: { id: string; text: string }[];
}
export function initialWatch(): Watch {
  return {
    offline: 0,
    unreadable: 0,
    outage: false,
    dataAlert: false,
    spike: false,
    warned: "",
    daily: "",
    pending: [],
  };
}

export function inspectFunds(
  w: Watch,
  value: { low: boolean; display: string } | null | undefined,
  now: number,
) {
  if (value === undefined) return;
  const clock = new Date(now + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
  const notify = (text: string) =>
    w.pending.push({ id: randomUUID(), text: "Formo 管家 · " + clock + "\n" + text });
  if (value === null) {
    w.billingErrors = (w.billingErrors ?? 0) + 1;
    if (w.billingErrors === 3) notify("连续 3 次无法查余额，请检查火山引擎费用只读权限和网络。");
    return;
  }
  w.billingErrors = 0;
  if (value.low && !w.low)
    notify(`火山引擎可用余额 ${value.display}，已到 ${lowBalance} 元提醒线。\n${recharge}`);
  if (!value.low && w.low) notify("火山引擎余额已恢复至 " + value.display + "。");
  w.low = value.low;
}

// Tick once per minute. Persist transitions before attempting a delivery.
export function inspect(
  w: Watch,
  now: number,
  health: string,
  today: Snapshot,
  previous: () => Snapshot,
  hour = 9,
  dailyText?: (yesterday: Snapshot) => string,
) {
  const at = new Date(now + 8 * 3600_000);
  const clock = at.toISOString().slice(0, 16).replace("T", " ");
  const events: string[] = [];
  w.offline = health.startsWith("正常") ? 0 : w.offline + 1;
  w.unreadable = today.error ? w.unreadable + 1 : 0;
  if (w.offline >= 3 && !w.outage) {
    events.push("连续 3 次服务探测失败 · " + health);
    w.outage = true;
  } else if (!w.offline && w.outage) {
    events.push("服务探测已恢复。");
    w.outage = false;
  }
  if (w.unreadable >= 3 && !w.dataAlert) {
    events.push("连续 3 次无法读取用量，请检查数据库路径和权限。");
    w.dataAlert = true;
  } else if (!w.unreadable && w.dataAlert) {
    events.push("用量统计已恢复。");
    w.dataAlert = false;
  }
  const { stats, ceiling, day } = today;
  if (stats) {
    if (stats.failures >= 3 && !w.spike)
      events.push(`近 15 分钟提交的任务中有 ${stats.failures} 个失败。`);
    w.spike = stats.failures >= 3;
    if (ceiling > 0 && stats.exposure >= ceiling * 0.8 && w.warned !== day) {
      events.push(`积分预算占用已达 ${stats.exposure}/${ceiling}，含预留，非人民币账单。`);
      w.warned = day;
    }
  }
  if (events.length)
    w.pending.push({ id: randomUUID(), text: "Formo 巡检 · " + clock + "\n" + events.join("\n") });
  if (at.getUTCHours() >= hour && w.daily !== day) {
    const yesterday = previous();
    if (dailyText || !yesterday.error) {
      w.pending.push({
        id: randomUUID(),
        text: dailyText ? dailyText(yesterday) : "昨日简报\n" + report(yesterday),
      });
      w.daily = day;
    }
  }
  if (w.pending.length > 24) w.pending.splice(0, w.pending.length - 24);
}

// WeChat can reject a proactive message when the conversation is stale.
// Keep the same client_id for retries, and only dequeue on acknowledgement.
export async function flush(
  w: Watch,
  send: (text: string, id: string) => Promise<void>,
  save: () => void,
) {
  for (let i = 0; i < 3 && w.pending.length; i++) {
    const next = w.pending[0]!;
    await send(next.text, next.id);
    w.pending.shift();
    save();
  }
}
