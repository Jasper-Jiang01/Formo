import type { Snapshot } from "./report.ts";

function completed(s: NonNullable<Snapshot["stats"]>) {
  return s.ok + s.bad + s.partial;
}

function priority(health: string, data: Snapshot, live: Snapshot) {
  const s = data.stats;
  if (!health.startsWith("正常")) return "先复查服务健康检查和容器状态，当前探测异常。";
  if (live.error || !s) return "先检查用量库，部分统计暂不可用。";
  if (live.stats && live.stats.failures >= 3)
    return "近 15 分钟失败集中，优先检查最近的任务和上游响应。";
  if (s.limitedFailures)
    return `${s.limitedFailures} 个失败的生图任务遇到限流，先核对方舟配额和请求并发。`;
  if (s.bad || s.partial || s.failed || s.unknown)
    return "有失败、部分成功或状态未知的任务，建议核对上游返回和结算记录。";
  if (s.limited || s.upstream) return "模型请求有异常，建议查看重试和上游响应。";
  if (!completed(s)) return "没有已完成的生图任务，暂时无法判断生图稳定性。";
  return "当前服务探测正常，昨日未发现任务失败。";
}

// The date labels separate the previous full day from live health and balance.
export function morning(
  health: string,
  live: Snapshot,
  data: Snapshot,
  before: Snapshot,
  fees: string,
) {
  const { stats: s, events: e, ceiling } = data;
  const b = before.stats;
  const lines = [
    `Formo 管家早报 · ${data.day}（昨日）`,
    priority(health, data, live),
    `当前 HTTP 探测 · ${health}`,
  ];
  if (s) {
    const n = completed(s);
    const prev = b ? completed(b) : 0;
    lines.push("", "生图表现");
    if (n) {
      lines.push(`共 ${n} 个 · 成功 ${s.ok} / 部分 ${s.partial} / 失败 ${s.bad}`);
      const rate = (s.ok * 100) / n;
      const diff = b && prev ? rate - (b.ok * 100) / prev : null;
      const trend =
        diff === null
          ? ""
          : Math.abs(diff) < 0.05
            ? "，与前日持平"
            : `，较前日${diff > 0 ? "上升" : "下降"} ${Math.abs(diff).toFixed(1)} 个百分点`;
      lines.push(`全部成功率 ${rate.toFixed(1)}%${trend}`);
    } else lines.push("暂无已完成任务");
    if (s.latency !== null)
      lines.push(
        `单次请求平均 ${(s.latency / 1000).toFixed(1)} 秒 · 限流 ${s.limited} 次 · 5xx ${s.upstream} 次`,
      );
    lines.push(`全平台失败 ${s.failed} 个 · 状态未知 ${s.unknown} 个`);
  }
  lines.push("", "使用情况");
  if (e) {
    const delta = before.events ? e.visits - before.events.visits : null;
    const trend =
      delta === null
        ? ""
        : delta === 0
          ? "（与前日持平）"
          : `（较前日 ${delta > 0 ? "+" : ""}${delta}）`;
    lines.push(`访问会话 ${e.visits}${trend} · 混搭完成 ${e.mixes} 次 · 导出点击 ${e.exports} 次`);
  } else lines.push("访问统计暂不可用");
  if (s) lines.push(`积分结算 ${s.charged} · 预算占用 ${s.exposure}/${ceiling}（含预留）`);
  lines.push("", fees);
  return lines.join("\n").trim();
}
