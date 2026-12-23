import type { Quality } from "./platform.ts";

export type SubscriptionTierId = "free" | "pro" | "team";

export interface SubscriptionTier {
  id: SubscriptionTierId;
  label: string;
  badge: string;
  allowedQualities: Quality[];
  maxDirections: number;
  monthlyUnits: number;
  dailyLimit: number;
  maxTask: number;
  maxConcurrency: number;
}

export const DIRECTION_BATCH_SIZE = 12;
export const MAX_DIRECTIONS = 100;

export const SUBSCRIPTION_TIERS: Record<SubscriptionTierId, SubscriptionTier> = {
  free: {
    id: "free",
    label: "免费体验",
    badge: "Free",
    allowedQualities: ["fast"],
    maxDirections: 3,
    monthlyUnits: 0,
    dailyLimit: 0,
    maxTask: 30,
    maxConcurrency: 1,
  },
  pro: {
    id: "pro",
    label: "Pro 专业版",
    badge: "Pro",
    allowedQualities: ["fast", "balanced", "high"],
    maxDirections: MAX_DIRECTIONS,
    monthlyUnits: 1200,
    dailyLimit: 40,
    maxTask: 150,
    maxConcurrency: 3,
  },
  team: {
    id: "team",
    label: "Studio 团队版",
    badge: "Team",
    allowedQualities: ["fast", "balanced", "high"],
    maxDirections: MAX_DIRECTIONS,
    monthlyUnits: 3600,
    dailyLimit: 60,
    maxTask: 300,
    maxConcurrency: 6,
  },
};

export const FREE_MAX_DIRECTIONS = SUBSCRIPTION_TIERS.free.maxDirections;

export function parseSubscriptionTier(raw?: string): SubscriptionTierId | undefined {
  const clean = raw?.trim().toLowerCase();
  if (clean === "studio") return "team";
  if (clean === "free" || clean === "pro" || clean === "team") return clean;
  return undefined;
}

export function tierAllowsQuality(tierId: SubscriptionTierId | undefined, quality: Quality): boolean {
  if (!tierId) return true;
  return SUBSCRIPTION_TIERS[tierId].allowedQualities.includes(quality);
}

export function tierMaxDirections(tierId: SubscriptionTierId | undefined): number {
  if (!tierId) return MAX_DIRECTIONS;
  return SUBSCRIPTION_TIERS[tierId].maxDirections;
}

export function tierAllowsDirectionCount(
  tierId: SubscriptionTierId | undefined,
  count: number,
): boolean {
  if (!tierId) return true;
  return count <= SUBSCRIPTION_TIERS[tierId].maxDirections;
}

export function estimateDirectionUnits(
  count: number,
  planUnits: number,
  perImageUnits: number,
): number {
  const n = Math.max(0, Math.round(count));
  if (n <= 0) return 0;
  const planBatches = Math.ceil(n / DIRECTION_BATCH_SIZE);
  return planUnits * planBatches + perImageUnits * n;
}

export function calculateAffordableDirections(
  availableUnits: number,
  planUnits: number,
  perImageUnits: number,
  maxCap = MAX_DIRECTIONS,
): number {
  const budget = Math.max(0, Math.floor(availableUnits));
  if (budget <= 0) return 0;
  if (perImageUnits <= 0 && planUnits <= 0) return maxCap;
  let lo = 0;
  let hi = Math.max(0, Math.floor(maxCap));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (estimateDirectionUnits(mid, planUnits, perImageUnits) <= budget) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

export function qualityRequiredTierLabel(quality: Quality): string {
  if (quality === "fast") return "Free / 全员可用";
  if (quality === "balanced") return "Pro 推荐";
  return "Pro / Max";
}
