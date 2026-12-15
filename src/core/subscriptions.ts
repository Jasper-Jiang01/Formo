import type { Quality } from "./platform.ts";

export type SubscriptionTierId = "free" | "pro" | "team";

export interface SubscriptionTier {
  id: SubscriptionTierId;
  label: string;
  badge: string;
  allowedQualities: Quality[];
  monthlyUnits: number;
  dailyLimit: number;
  maxTask: number;
  maxConcurrency: number;
}

export const SUBSCRIPTION_TIERS: Record<SubscriptionTierId, SubscriptionTier> = {
  free: {
    id: "free",
    label: "免费体验",
    badge: "Free",
    allowedQualities: ["fast"],
    monthlyUnits: 120,
    dailyLimit: 30,
    maxTask: 15,
    maxConcurrency: 1,
  },
  pro: {
    id: "pro",
    label: "Pro 专业版",
    badge: "Pro",
    allowedQualities: ["fast", "balanced", "high"],
    monthlyUnits: 1200,
    dailyLimit: 200,
    maxTask: 40,
    maxConcurrency: 3,
  },
  team: {
    id: "team",
    label: "Team 团队版",
    badge: "Team",
    allowedQualities: ["fast", "balanced", "high"],
    monthlyUnits: 5000,
    dailyLimit: 800,
    maxTask: 80,
    maxConcurrency: 6,
  },
};

export function parseSubscriptionTier(raw?: string): SubscriptionTierId | undefined {
  const clean = raw?.trim().toLowerCase();
  if (clean === "free" || clean === "pro" || clean === "team") return clean;
  return undefined;
}

export function tierAllowsQuality(tierId: SubscriptionTierId | undefined, quality: Quality): boolean {
  if (!tierId) return true;
  return SUBSCRIPTION_TIERS[tierId].allowedQualities.includes(quality);
}

export function qualityRequiredTierLabel(quality: Quality): string {
  if (quality === "fast") return "Free / 全员可用";
  if (quality === "balanced") return "Pro 推荐";
  return "Pro / Max";
}
