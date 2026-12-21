import { useState } from "react";
import { ArrowUpRight, Check, CircleCheck, Copy, Info } from "lucide-react";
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

export function Recharge({ login }: { login: boolean }) {
  const [selected, setSelected] = useState(CREDIT_PACKS[0]!);
  const total = selected.baseCredits + selected.bonusCredits;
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
      <OrderAction
        key={selected.id}
        summary={`${selected.name} · ${count(total)} 积分（含赠 ${count(selected.bonusCredits)}）· ¥${selected.price}`}
        login={login}
        label="充值"
      />
    </>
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
                每月 {count(plan.monthlyCredits)} 积分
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
