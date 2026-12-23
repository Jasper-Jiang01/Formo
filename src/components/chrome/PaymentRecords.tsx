import { useCallback, useEffect, useRef, useState } from "react";
import { fetchPaymentHistory, fetchPaymentOrderStatus, type PaymentHistory } from "@core/platform.ts";
import { Button } from "@/components/ui/index.ts";

const statuses = { pending: "待支付", paid: "已到账", failed: "失败", expired: "已过期" };
const entries = { welcome: "注册赠送", recharge: "充值到账", grant: "赠送", hold: "任务预扣", refund: "任务退还" };
const date = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short",
});

export function PaymentRecords({ onPaid }: { onPaid?: () => Promise<void> }) {
  const [data, setData] = useState<PaymentHistory>();
  const [message, setMessage] = useState<string>();
  const [checking, setChecking] = useState<string>();
  const request = useRef(0);
  const reload = useCallback(async () => {
    const id = ++request.current;
    try {
      const result = await fetchPaymentHistory();
      if (request.current === id) setData(result);
    } catch {
      if (request.current === id) setMessage("暂时无法读取记录，请刷新重试。");
    }
  }, []);
  useEffect(() => {
    void reload();
    return () => { request.current++; };
  }, [reload]);

  async function verify(id: string) {
    setChecking(id);
    setMessage(undefined);
    try {
      const { status, error } = await fetchPaymentOrderStatus(id);
      if (status?.status === "paid") {
        await onPaid?.();
        setMessage("已确认到账，余额已更新。");
      } else {
        setMessage(error || status?.warning || "尚未查到付款，请稍后再核实。");
      }
      void reload();
    } finally {
      setChecking(undefined);
    }
  }

  return (
    <div className="space-y-3 text-xs text-ink-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-ink">最近充值订单</h3>
        <Button variant="ghost" size="sm" disabled={Boolean(checking)}
          onClick={() => { setMessage(undefined); void reload(); void onPaid?.(); }}>
          刷新记录
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
      {!data && !message && <p>正在读取记录…</p>}
      {data && !data.orders.length && <p>暂无充值订单</p>}
      {data?.orders.map(order => (
        <div key={order.orderId} className="flex items-center justify-between gap-2 border-b border-line pb-3">
          <div className="min-w-0 space-y-1">
            <p className="font-medium text-ink">{order.credits} 积分 · ¥{order.amount} · {statuses[order.status]}</p>
            <p>{date.format(order.createdAt)} · {order.channel === "alipay" ? "支付宝" : "微信支付"}</p>
            <p className="select-text break-all text-muted">{order.orderId}</p>
          </div>
          {(order.status === "pending" || order.status === "expired") && (
            <Button variant="secondary" size="sm" disabled={Boolean(checking)} onClick={() => void verify(order.orderId)}>
              {checking === order.orderId ? "查询中…" : "核实到账"}
            </Button>
          )}
        </div>
      ))}
      {Boolean(data?.ledger.length) && <h3 className="pt-2 text-sm font-medium text-ink">永久积分明细</h3>}
      {data?.ledger.map(item => (
        <div key={item.id} className="flex justify-between gap-3 tabular-nums">
          <span title={item.ref || undefined}>
            {item.kind === "hold" && item.jobStatus === "ready" ? "任务消费" : entries[item.kind]} · {date.format(item.time)}
          </span>
          <span className="text-ink">{item.delta > 0 ? "+" : ""}{item.delta} · 余额 {item.balance}</span>
        </div>
      ))}
    </div>
  );
}
