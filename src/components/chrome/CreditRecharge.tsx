import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, CircleCheck, Copy, Info, Loader2, RefreshCw } from "lucide-react";
import {
  createPaymentOrder,
  fetchPaymentOrderStatus,
  type Capabilities,
  type CreatedPaymentOrder,
  type PaymentChannel,
  type PaymentOrderStatus,
} from "@core/platform.ts";
import { CREDIT_PACKS, MEMBERSHIP_PLANS, formatUnitPrice } from "@core/pricingPlans.ts";
import { Button } from "@/components/ui/index.ts";

function checkoutUrl() {
  if (import.meta.env.VITE_ENABLE_PURCHASES !== "1") return;
  const url = import.meta.env.VITE_UPGRADE_URL?.trim();
  if (url && URL.canParse(url) && new URL(url).protocol === "https:") return url;
}
const checkout = checkoutUrl();

function OrderAction({
  summary,
  login,
  label,
}: {
  summary: string;
  login: boolean;
  label: string;
}) {
  const [result, setResult] = useState<"copied" | "manual">();
  const request = `Formo · ${label}申请\n${summary}\n请确认开通方式和到账时间。`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(request);
      setResult("copied");
    } catch {
      setResult("manual");
    }
  };
  return (
    <div className="mt-2.5 border-t border-line pt-2.5 sm:mt-3.5 sm:pt-3.5">
      <div
        className="mb-2 sm:mb-3 flex items-start gap-1.5 text-xs leading-[18px] text-ink-2"
        role="status"
      >
        <Info size={13} className="mt-0.5 shrink-0" />
        {login
          ? "请先登录，再为当前账号办理。"
          : checkout
            ? "将在新窗口打开办理页面，请核对账号和所选方案。完成后可刷新余额。"
            : result === "copied"
              ? "申请已复制，尚未扣款。请发给 Formo 管理员，并注明充值账号。"
              : result === "manual"
                ? "浏览器无法自动复制，请复制下方申请并发给 Formo 管理员。"
                : "暂未开放在线支付。可复制申请，联系 Formo 管理员确认充值方式。"}
      </div>
      {result === "manual" && !login && (
        <textarea
          ref={(field) => {
            if (field) field.focus();
          }}
          readOnly
          aria-label="申请内容"
          value={request}
          onFocus={(e) => e.target.select()}
          className="mb-2 h-20 w-full resize-none rounded-xl border border-line bg-well px-3 py-2 text-xs leading-5"
        />
      )}
      {checkout && !login ? (
        <Button asChild variant="primary" size="lg" className="w-full">
          <a href={checkout} target="_blank" rel="noopener noreferrer">
            前往{label}
            <ArrowUpRight size={16} />
          </a>
        </Button>
      ) : (
        <Button variant="primary" size="lg" className="w-full" onClick={copy} disabled={login}>
          {result === "copied" ? (
            <>
              <Check size={16} />
              已复制{label}申请
            </>
          ) : (
            <>
              <Copy size={15} />
              复制{label}申请
            </>
          )}
        </Button>
      )}
    </div>
  );
}

const count = (n: number) => n.toLocaleString("zh-CN");

const CHANNEL_LABELS: Record<PaymentChannel, string> = {
  alipay: "支付宝",
  wxpay: "微信支付",
};

export function Recharge({
  login,
  payments,
  onPaid,
}: {
  login: boolean;
  payments?: Capabilities["payments"];
  onPaid?: () => Promise<void>;
}) {
  const [selected, setSelected] = useState(CREDIT_PACKS[0]!);
  const availableChannels = payments?.enabled && payments.channels.length ? payments.channels : [];
  const [channel, setChannel] = useState<PaymentChannel>(availableChannels[0] ?? "alipay");
  const [creating, setCreating] = useState(false);
  const [payError, setPayError] = useState<string>();
  const [activeOrder, setActiveOrder] = useState<CreatedPaymentOrder>();
  useEffect(() => {
    if (availableChannels.length && !availableChannels.includes(channel)) {
      setChannel(availableChannels[0]!);
    }
  }, [availableChannels, channel]);

  const total = selected.baseCredits + selected.bonusCredits;
  const zpayEnabled = Boolean(payments?.enabled && availableChannels.length > 0);

  const handleCreateOrder = async () => {
    setPayError(undefined);
    setCreating(true);
    try {
      const res = await createPaymentOrder(selected.id, channel);
      if (res.error || !res.order) {
        setPayError(res.error || "创建支付订单失败，请稍后重试");
        return;
      }
      setActiveOrder(res.order);

    } finally {
      setCreating(false);
    }
  };

  if (activeOrder) {
    return <Checkout key={activeOrder.orderId} activeOrder={activeOrder} onPaid={onPaid}
      onBack={() => { setActiveOrder(undefined); setPayError(undefined); }} />;
  }

  return (
    <>
      <fieldset className="grid min-w-0 grid-cols-2 gap-2.5">
        <legend className="sr-only">选择积分包</legend>
        {CREDIT_PACKS.map((pack) => {
          const credits = count(pack.baseCredits + pack.bonusCredits);
          const checked = selected.id === pack.id;
          return (
            <label
              key={pack.id}
              className={`relative min-w-0 cursor-pointer rounded-[14px] border px-3 py-2 sm:py-3 transition has-focus-visible:ring-2 has-focus-visible:ring-accent sm:px-4 ${checked ? "border-accent bg-accent/10" : "border-line bg-well/50 hover:border-line-strong hover:bg-fill-hover"}`}
            >
              <input
                type="radio"
                name="credit-pack"
                className="sr-only"
                value={pack.id}
                checked={checked}
                onChange={() => setSelected(pack)}
              />
              <span className="flex items-center justify-between gap-1">
                <span className="text-[17px] leading-6 font-semibold tracking-tight tabular-nums sm:text-[20px]">
                  {credits}{" "}
                  <span className="text-[11px] font-normal tracking-normal text-ink-2 sm:text-xs">
                    积分
                  </span>
                </span>
                {checked ? (
                  <CircleCheck
                    size={17}
                    className="shrink-0 fill-accent text-surface"
                    aria-hidden
                  />
                ) : (
                  <span className="size-4 shrink-0 rounded-full border border-line-strong" />
                )}
              </span>
              <span className="mt-1.5 sm:mt-2 flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 text-xs">
                <span className="text-[13px] font-medium tabular-nums">¥{pack.price}</span>
                <span className={pack.bonusCredits ? "text-accent-bright" : "text-muted"}>
                  {pack.bonusCredits ? `含赠 ${count(pack.bonusCredits)}` : "基础包"}
                </span>
              </span>
            </label>
          );
        })}
      </fieldset>
      <div className="mt-2.5 sm:mt-3.5 flex flex-wrap items-center justify-between gap-1 text-xs">
        <span className="text-ink-2">
          {selected.name} · {formatUnitPrice(selected.price, total)}
        </span>
        <span className="text-ink-2">
          合计{" "}
          <strong className="text-[16px] font-semibold text-ink tabular-nums">
            ¥{selected.price}
          </strong>
        </span>
      </div>
      {zpayEnabled && !login ? (
        <div className="mt-2.5 border-t border-line pt-2.5 sm:mt-3.5 sm:pt-3.5">
          {availableChannels.length > 1 && (
            <div className="mb-2.5 flex items-center gap-2">
              <span className="text-xs text-ink-2">支付方式：</span>
              {availableChannels.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannel(ch)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    channel === ch
                      ? "border-accent bg-accent/15 text-ink"
                      : "border-line bg-well/50 text-ink-2 hover:border-line-strong"
                  }`}
                >
                  {CHANNEL_LABELS[ch]}
                </button>
              ))}
            </div>
          )}
          {payError && (
            <p className="mb-2 text-xs text-amber-500" role="alert">
              {payError}
            </p>
          )}
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            disabled={creating}
            onClick={() => void handleCreateOrder()}
          >
            {creating ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                正在创建订单...
              </>
            ) : (
              <>
                使用{CHANNEL_LABELS[channel]}支付 ¥{selected.price}
              </>
            )}
          </Button>
          <p className="mt-2 text-center text-[11px] text-muted">
            充值积分永久有效，不按日清零，失败自动退还。
          </p>
        </div>
      ) : (
        <OrderAction
          key={selected.id}
          summary={`${selected.name} · ${count(total)} 积分（含赠 ${count(selected.bonusCredits)}）· ¥${selected.price}`}
          login={login}
          label="充值"
        />
      )}
    </>
  );
}

// Scope all requests and state to a single order, including manual refresh.
function Checkout({ activeOrder, onPaid, onBack }: {
  activeOrder: CreatedPaymentOrder;
  onPaid?: () => Promise<void>;
  onBack: () => void;
}) {
  const [orderStatus, setOrderStatus] = useState<PaymentOrderStatus["status"]>("pending");
  const [checking, setChecking] = useState(false);
  const [payError, setPayError] = useState<string>();
  const busy = useRef(false);
  const mounted = useRef(false);
  const check = useCallback(async (manual: boolean) => {
    if (busy.current || orderStatus !== "pending") return;
    busy.current = true;
    if (manual) setChecking(true);
    try {
      const { status, error } = await fetchPaymentOrderStatus(activeOrder.orderId);
      if (!mounted.current) return;
      if (!status) {
        setPayError(error);
        return;
      }
      setOrderStatus(status.status);
      if (status.status === "paid") {
        await onPaid?.();
      } else if (manual || status.warning) {
        setPayError(status.warning || "暂未确认到账，系统会继续核对，请勿重复付款。");
      }
    } finally {
      busy.current = false;
      if (manual && mounted.current) setChecking(false);
    }
  }, [orderStatus, activeOrder.orderId, onPaid]);
  useEffect(() => {
    mounted.current = true;
    const timer = orderStatus === "pending" ? window.setInterval(() => void check(false), 2500) : undefined;
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, [orderStatus, check]);

    const payLink = activeOrder.payUrl || activeOrder.qrCode;
    return (
      <div className="rounded-2xl border border-line bg-well/60 p-4">
        {orderStatus === "paid" ? (
          <div className="flex flex-col items-center py-4 text-center">
            <CircleCheck size={36} className="text-emerald-500" />
            <p className="mt-2.5 text-sm font-semibold text-ink">
              支付成功，已到账 +{count(activeOrder.credits)} 永久积分
            </p>
            <p className="mt-1 text-xs text-ink-2">
              订单号：{activeOrder.orderId} · ¥{activeOrder.amount}
            </p>
            <Button
              variant="primary"
              size="sm"
              className="mt-4"
              onClick={onBack}
            >
              继续创作
            </Button>
          </div>
        ) : orderStatus !== "pending" ? (
          <div className="space-y-3 py-4 text-center text-sm">
            <p>{orderStatus === "expired" ? "支付页面已过期" : "支付失败"}</p>
            <p className="text-xs text-muted">如已扣款，请在充值记录中核实，勿重复支付。</p>
            <Button onClick={onBack}>返回重选</Button>
          </div>
        ) : (
          <div className="flex flex-col items-center text-center">
            <div className="text-xs font-medium text-ink-2">
              {CHANNEL_LABELS[activeOrder.channel]}支付 · {activeOrder.packName}（
              {count(activeOrder.credits)} 积分）
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-ink">
              ¥{activeOrder.amount}
            </div>
            {activeOrder.qrImage ? (
              <div className="mt-3 rounded-xl bg-white p-2.5 shadow-sm">
                <img
                  src={activeOrder.qrImage}
                  alt={`${CHANNEL_LABELS[activeOrder.channel]}收款二维码`}
                  className="size-44 object-contain"
                />
              </div>
            ) : null}
            <p className="mt-3 text-xs text-ink-2">
              {activeOrder.qrImage
                ? `请使用${CHANNEL_LABELS[activeOrder.channel]}扫描上方二维码完成付款，到账后自动加积分。`
                : `请点击下方按钮前往${CHANNEL_LABELS[activeOrder.channel]}收银台完成付款，到账后自动加积分。`}
            </p>
            {payError && <p className="mt-2 text-xs text-amber-500">{payError}</p>}
            <div className="mt-3.5 flex w-full flex-wrap items-center justify-center gap-2">
              {payLink && (
                <Button asChild variant="primary" size="sm" className="min-w-32">
                  <a href={payLink} target="_blank" rel="noopener noreferrer">
                    打开{CHANNEL_LABELS[activeOrder.channel]}支付
                    <ArrowUpRight size={14} />
                  </a>
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={checking}
                onClick={() => void check(true)}
              >
                <RefreshCw size={13} className={checking ? "animate-spin" : undefined} />
                已付款，刷新状态
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={onBack}
              >
                返回重选
              </Button>
            </div>
            <p className="mt-2.5 text-[11px] text-muted">
              订单号：{activeOrder.orderId} · 自动检测付款状态中...
            </p>
          </div>
        )}
      </div>
    );
  }

// Existing opt-in membership offers remain separate from one-time packs.
export function Membership({ tier, login }: { tier?: string; login: boolean }) {
  const [annual, setAnnual] = useState(false);
  const current = tier === "team" ? "studio" : tier;
  const options = MEMBERSHIP_PLANS.filter((p) => p.monthlyPrice > 0);
  const [selection, select] = useState(options.find((p) => p.id !== current)?.id);
  const chosen = options.find((p) => p.id === selection);
  return (
    <div className="text-[13px]">
      <label className="mb-3 flex items-center gap-2 text-ink-2">
        <input type="checkbox" checked={annual} onChange={(e) => setAnnual(e.target.checked)} />
        按年付费
      </label>
      <fieldset className="grid gap-2">
        <legend className="sr-only">选择会员方案</legend>
        {options.map((plan) => (
          <label
            key={plan.id}
            className="flex cursor-pointer items-center gap-3 rounded-xl border border-line p-3 has-checked:border-accent"
          >
            <input
              type="radio"
              name="membership"
              checked={plan.id === selection}
              disabled={plan.id === current}
              onChange={() => select(plan.id)}
            />
            <span className="flex-1">
              {plan.name}
              {plan.id === current && " · 当前方案"}
              <span className="mt-1 block text-xs text-ink-2">
                每月 {count(plan.monthlyCredits)} 积分 · 每日另赠 {plan.dailyFreeCredits} 积分
              </span>
            </span>
            <span>
              {annual ? `¥${plan.yearlyMonthlyPrice * 12} / 年` : `¥${plan.monthlyPrice} / 月`}
            </span>
          </label>
        ))}
      </fieldset>
      {chosen && chosen.id !== current && (
        <OrderAction
          key={chosen.id + annual}
          label="开通"
          login={login}
          summary={`${chosen.name} · ${annual ? `¥${chosen.yearlyMonthlyPrice * 12} / 年` : `¥${chosen.monthlyPrice} / 月`}`}
        />
      )}
    </div>
  );
}
