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
    monthlyCredits: 0,
    dailyFreeCredits: 40,
    maxDirections: 3,
    features: [
      "每日赠送 40 免费积分（当日有效）",
      "单次最多发散 3 个方向",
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
    monthlyCredits: 1200,
    dailyFreeCredits: 40,
    maxDirections: 9,
    highlighted: true,
    features: [
      "每月 1,200 积分（约出图 1,200 张）",
      "叠加每日赠送 40 积分",
      "单次最多发散 9 个方向",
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
    monthlyCredits: 3600,
    dailyFreeCredits: 60,
    maxDirections: 12,
    features: [
      "每月 3,600 积分（约出图 3,600 张）",
      "叠加每日赠送 60 积分",
      "单次最多发散 12 个方向",
      "极速专属通道 + 商业授权 + 批量导出",
    ],
  },
];

export const CREDIT_PACKS: CreditPack[] = [
  {
    id: "pack-starter",
    name: "轻量体验包",
    price: 19,
    baseCredits: 300,
    bonusCredits: 0,
    validity: "永久有效",
  },
  {
    id: "pack-creator",
    name: "创作加油包",
    badge: "推荐",
    price: 49,
    baseCredits: 850,
    bonusCredits: 150,
    validity: "永久有效",
    highlighted: true,
  },
  {
    id: "pack-studio",
    name: "工作室大包",
    badge: "送 600",
    price: 129,
    baseCredits: 2400,
    bonusCredits: 600,
    validity: "永久有效",
  },
  {
    id: "pack-enterprise",
    name: "高频囤货包",
    badge: "最划算",
    price: 299,
    baseCredits: 6000,
    bonusCredits: 2000,
    validity: "永久有效",
  },
];

export const CREDIT_COST_RULES: CreditCostRule[] = [
  { action: "视觉探索生图", costLabel: "1 积分 / 方向", note: "按实际成功张数结算，失败自动退还" },
  { action: "混搭融合生成", costLabel: "1 积分 / 次", note: "多来源风格与配色自动融合" },
  { action: "局部精修 / 换背景", costLabel: "1 积分 / 次", note: "保留主体结构，重绘光影与背景" },
  { action: "取色 / 排版 / SVG·PNG 导出", costLabel: "0 积分", note: "本地即时完成，永久免费" },
];

export function formatUnitPrice(price: number, totalCredits: number): string {
  if (price <= 0 || totalCredits <= 0) return "免费";
  const fen = (price / totalCredits) * 100;
  return `约 ¥${(fen / 100).toFixed(3)} / 积分`;
}
