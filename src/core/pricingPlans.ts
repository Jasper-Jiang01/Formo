import { SUBSCRIPTION_TIERS } from "./subscriptions.ts";

export interface MembershipPlan {
  id: "free" | "pro" | "studio";
  name: string;
  badge?: string;
  tagline: string;
  monthlyPrice: number;
  yearlyMonthlyPrice: number;
  monthlyCredits: number;
  dailyFreeCredits: number;
  maxDirections: number;
  features: string[];
  highlighted?: boolean;
}

export interface CreditPack {
  id: string;
  name: string;
  badge?: string;
  price: number;
  baseCredits: number;
  bonusCredits: number;
  validity: string;
  highlighted?: boolean;
}

export interface CreditCostRule {
  action: string;
  costLabel: string;
  note: string;
}

export const MEMBERSHIP_PLANS: MembershipPlan[] = [
  {
    id: "free",
    name: "免费体验",
    tagline: "轻度灵感验证与本地工作流",
    monthlyPrice: 0,
    yearlyMonthlyPrice: 0,
    monthlyCredits: SUBSCRIPTION_TIERS.free.monthlyUnits,
    dailyFreeCredits: SUBSCRIPTION_TIERS.free.dailyLimit,
    maxDirections: SUBSCRIPTION_TIERS.free.maxDirections,
    features: [
      "新用户注册一次性赠送 15 积分（永久有效）",
      `单次最多发散 ${SUBSCRIPTION_TIERS.free.maxDirections} 个方向`,
      "标准出图队列",
      "本地取色、排版与导出 0 积分",
    ],
  },
  {
    id: "pro",
    name: "标准版 Pro",
    badge: "最受欢迎",
    tagline: "适合独立设计师日常高频出图",
    monthlyPrice: 39,
    yearlyMonthlyPrice: 29,
    monthlyCredits: SUBSCRIPTION_TIERS.pro.monthlyUnits,
    dailyFreeCredits: SUBSCRIPTION_TIERS.pro.dailyLimit,
    maxDirections: SUBSCRIPTION_TIERS.pro.maxDirections,
    highlighted: true,
    features: [
      `每月 ${SUBSCRIPTION_TIERS.pro.monthlyUnits} 积分，张数按实际模型报价计算`,
      `叠加每日赠送 ${SUBSCRIPTION_TIERS.pro.dailyLimit} 积分`,
      `单次最多发散 ${SUBSCRIPTION_TIERS.pro.maxDirections} 个方向`,
      "优先出图队列 + 商业使用授权",
    ],
  },
  {
    id: "studio",
    name: "专业版 Studio",
    badge: "性价比最高",
    tagline: "适合设计团队与批量视觉探索",
    monthlyPrice: 99,
    yearlyMonthlyPrice: 75,
    monthlyCredits: SUBSCRIPTION_TIERS.team.monthlyUnits,
    dailyFreeCredits: SUBSCRIPTION_TIERS.team.dailyLimit,
    maxDirections: SUBSCRIPTION_TIERS.team.maxDirections,
    features: [
      `每月 ${SUBSCRIPTION_TIERS.team.monthlyUnits} 积分，张数按实际模型报价计算`,
      `叠加每日赠送 ${SUBSCRIPTION_TIERS.team.dailyLimit} 积分`,
      `单次最多发散 ${SUBSCRIPTION_TIERS.team.maxDirections} 个方向`,
      "极速专属通道 + 商业授权 + 批量导出",
    ],
  },
];

export const CREDIT_PACKS: CreditPack[] = [
  {
    id: "pack-starter",
    name: "轻量体验包",
    price: 9.9,
    baseCredits: 80,
    bonusCredits: 0,
    validity: "永久有效",
  },
  {
    id: "pack-creator",
    name: "创作加油包",
    badge: "推荐",
    price: 39,
    baseCredits: 320,
    bonusCredits: 30,
    validity: "永久有效",
    highlighted: true,
  },
  {
    id: "pack-studio",
    name: "设计师大包",
    badge: "送 150",
    price: 99,
    baseCredits: 850,
    bonusCredits: 150,
    validity: "永久有效",
  },
  {
    id: "pack-enterprise",
    name: "工作室囤货包",
    badge: "最划算",
    price: 199,
    baseCredits: 1800,
    bonusCredits: 400,
    validity: "永久有效",
  },
];

export const CREDIT_COST_RULES: CreditCostRule[] = [
  { action: "快速 / 均衡生图与编辑", costLabel: "默认 5 积分 / 张", note: "按实际成功张数结算，失败自动退还" },
  { action: "高质量精修生图", costLabel: "参考 10 积分 / 张", note: "实际扣费以当前模型报价为准" },
  { action: "创意规划 / 读图分析", costLabel: "按模型报价", note: "多步规划按实际执行步数结算" },
  { action: "取色 / 排版 / SVG·PNG 导出", costLabel: "0 积分", note: "本地即时完成，永久免费" },
];

export function formatUnitPrice(price: number, totalCredits: number): string {
  if (price <= 0 || totalCredits <= 0) return "免费";
  const fen = (price / totalCredits) * 100;
  return `约 ¥${(fen / 100).toFixed(3)} / 积分`;
}
