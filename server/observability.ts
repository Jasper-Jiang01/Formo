import { randomUUID } from "node:crypto";

export interface LangfuseGenerationEvent {
  requestId: string;
  userId: string;
  name: string;
  task: string;
  quality?: string;
  model: string;
  backup?: boolean;
  status: "ready" | "partial" | "failed" | "cancelled";
  latencyMs: number;
  units?: number;
  input?: unknown;
  output?: unknown;
  error?: string;
  usage?: { promptTokens?: number; completionTokens?: number };
  tags?: string[];
}

export interface LangfuseTracer {
  readonly enabled: boolean;
  recordGeneration(event: LangfuseGenerationEvent): Promise<void>;
}

const DATA_IMG_RE = /^data:image\/[a-zA-Z0-9+.-]+;base64,/;
const SECRET_KEY_RE = /(?:api[_-]?key|secret|token|password|authorization|cookie)/i;

/**
 * Strips raw base64 images and secret fields before sending any payload to Langfuse.
 */
export function sanitizeForTrace(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (typeof value === "string") {
    if (DATA_IMG_RE.test(value)) return `[image:${value.length}b]`;
    return value.length > 1200 ? `${value.slice(0, 1200)}…` : value;
  }
  if (value === null || value === undefined || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 12).map((item) => sanitizeForTrace(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY_RE.test(k)) {
      out[k] = "[redacted]";
    } else {
      out[k] = sanitizeForTrace(v, depth + 1);
    }
  }
  return out;
}

const NOOP_TRACER: LangfuseTracer = {
  enabled: false,
  async recordGeneration() {
    // Langfuse not configured
  },
};

export function createLangfuseTracer(
  env: Record<string, string>,
  transport: typeof fetch = fetch,
): LangfuseTracer {
  const publicKey = (env.LANGFUSE_PUBLIC_KEY || "").trim();
  const secretKey = (env.LANGFUSE_SECRET_KEY || "").trim();
  if (!publicKey || !secretKey) return NOOP_TRACER;

  const baseUrl = (env.LANGFUSE_BASE_URL || "https://cloud.langfuse.com")
    .trim()
    .replace(/\/+$/, "");
  const authHeader = "Basic " + Buffer.from(`${publicKey}:${secretKey}`).toString("base64");

  return {
    enabled: true,
    async recordGeneration(event: LangfuseGenerationEvent): Promise<void> {
      const endIso = new Date().toISOString();
      const startIso = new Date(Math.max(0, Date.now() - Math.max(0, event.latencyMs))).toISOString();
      const traceId = event.requestId || randomUUID();
      const genId = randomUUID();
      const batch = [
        {
          id: randomUUID(),
          type: "trace-create",
          timestamp: endIso,
          body: {
            id: traceId,
            name: event.name,
            userId: event.userId,
            tags: [
              "altera",
              event.task,
              ...(event.quality ? [`quality:${event.quality}`] : []),
              ...(event.backup ? ["backup"] : []),
              ...(event.tags ?? []),
            ],
            input: sanitizeForTrace(event.input),
            output: sanitizeForTrace(event.output),
            metadata: {
              status: event.status,
              units: event.units,
              backup: Boolean(event.backup),
              ...(event.error ? { error: event.error } : {}),
            },
          },
        },
        {
          id: randomUUID(),
          type: "generation-create",
          timestamp: endIso,
          body: {
            id: genId,
            traceId,
            name: `${event.task}:${event.model}`,
            model: event.model,
            startTime: startIso,
            endTime: endIso,
            level: event.status === "failed" ? "ERROR" : event.status === "partial" ? "WARNING" : "DEFAULT",
            statusMessage: event.error,
            input: sanitizeForTrace(event.input),
            output: sanitizeForTrace(event.output),
            usage:
              event.usage?.promptTokens || event.usage?.completionTokens
                ? {
                    input: event.usage.promptTokens ?? 0,
                    output: event.usage.completionTokens ?? 0,
                  }
                : undefined,
            metadata: {
              task: event.task,
              quality: event.quality,
              latencyMs: event.latencyMs,
              units: event.units,
              backup: Boolean(event.backup),
            },
          },
        },
      ];

      try {
        const res = await transport(`${baseUrl}/api/public/ingestion`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: authHeader,
          },
          body: JSON.stringify({ batch }),
          signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) {
          await res.body?.cancel().catch(() => undefined);
        }
      } catch {
        // Observability must never interrupt or fail user requests.
      }
    },
  };
}
