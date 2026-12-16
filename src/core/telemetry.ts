import { safeRandomUUID } from "./uuid.ts";
import type { FailureCategory } from "./userErrors.ts";

export type TelemetryEventName =
  | "landing_view"
  | "demo_interact"
  | "mix_start"
  | "mix_complete"
  | "generate_start"
  | "generate_success"
  | "generate_fail"
  | "export_click"
  | "share_create";

const SESSION_KEY = "altera_telemetry_session_v1";

function getSessionId(): string {
  if (typeof window === "undefined") return "ssr";
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing && existing.length >= 8) return existing;
    const created = safeRandomUUID();
    window.sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return safeRandomUUID();
  }
}

export interface TrackEventOptions {
  reason?: FailureCategory | string;
  meta?: Record<string, string | number | boolean | undefined>;
}

/**
 * Lightweight, non-blocking product telemetry for the 3 core funnel metrics:
 * generate success rate, first-mix completion rate, and export rate.
 * Never throws or blocks user interactions.
 */
export function trackEvent(event: TelemetryEventName, options?: TrackEventOptions): void {
  if (typeof window === "undefined") return;
  try {
    const payload = JSON.stringify({
      event,
      sessionId: getSessionId(),
      ...(options?.reason ? { reason: options.reason } : {}),
      ...(options?.meta ? { meta: options.meta } : {}),
    });
    if (typeof fetch === "function") {
      void fetch("/api/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(() => {
        // Telemetry must never surface errors to the user.
      });
    }
  } catch {
    // Ignore storage/serialization errors.
  }
}
