/**
 * Classifies upstream AI provider HTTP errors into safe, actionable categories
 * without ever leaking raw provider error payloads or credentials to clients.
 */

export type UpstreamErrorKind =
  | "model_not_found"
  | "quota_exceeded"
  | "rate_limited"
  | "auth_failed"
  | "service_unavailable"
  | "bad_request"
  | "server_error";

export interface ClassifiedUpstreamError {
  kind: UpstreamErrorKind;
  status: number;
  /** Structured provider error code if present (sanitized, safe to log). */
  code?: string;
  /** True only when the upstream definitively rejected the call before execution (zero billing). */
  safeToFallback: boolean;
  /** Safe, actionable Chinese message for the canvas UI. */
  userMessage: string;
}

const KNOWN_CODE_RE = /^[A-Za-z0-9._-]{2,80}$/;

function extractErrorMeta(rawText: string): { code?: string; hint: string } {
  const trimmed = rawText.trim();
  if (!trimmed) return { hint: "" };
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { code?: unknown; type?: unknown; message?: unknown };
      code?: unknown;
      type?: unknown;
      message?: unknown;
    };
    const err = parsed.error && typeof parsed.error === "object" ? parsed.error : parsed;
    const rawCode =
      typeof err.code === "string"
        ? err.code
        : typeof err.type === "string"
          ? err.type
          : typeof parsed.code === "string"
            ? parsed.code
            : undefined;
    const code = rawCode && KNOWN_CODE_RE.test(rawCode) ? rawCode : undefined;
    const msg =
      typeof err.message === "string"
        ? err.message
        : typeof parsed.message === "string"
          ? parsed.message
          : "";
    return { code, hint: `${code ?? ""} ${msg}`.toLowerCase() };
  } catch {
    return { hint: trimmed.slice(0, 500).toLowerCase() };
  }
}

export async function readUpstreamErrorBody(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 4096);
  } catch {
    return "";
  }
}

export function classifyUpstreamError(
  status: number,
  rawBody: string,
  meta: { provider: string; model: string },
): ClassifiedUpstreamError {
  const { code, hint } = extractErrorMeta(rawBody);
  const { provider, model } = meta;

  const isQuota =
    status === 402 ||
    /setlimitexceeded|insufficient_quota|insufficientbalance|quota_exceeded|accountoverdue|allocationquota|arrearage|balance.*not enough|safe experience|free.*limit|limit.*exceeded/.test(
      hint,
    );

  const isModelNotFound =
    status === 404 ||
    /invalidendpointormodel|model_not_found|modelnotfound|modelnotopen|does not exist|not activated|not found.*model/.test(
      hint,
    );

  const isAuth =
    status === 401 ||
    /authenticationerror|invalid_api_key|invalidapikey|unauthorized|access denied/.test(hint);

  if (isQuota) {
    return {
      kind: "quota_exceeded",
      status,
      code,
      safeToFallback: true,
      userMessage: `模型 ${model} 额度已用完或触发限额保护（${status}），请检查 ${provider} 额度或切换模型`,
    };
  }

  if (isModelNotFound) {
    return {
      kind: "model_not_found",
      status,
      code,
      safeToFallback: true,
      userMessage: `模型 ${model} 未开通或版本已下线（${status}），请运行 npm run doctor 检查或更新模型 ID`,
    };
  }

  if (isAuth) {
    return {
      kind: "auth_failed",
      status,
      code,
      safeToFallback: true,
      userMessage: `${provider} 密钥无效或无权访问 ${model}（${status}），请检查 .env.local 配置`,
    };
  }

  if (status === 429) {
    return {
      kind: "rate_limited",
      status,
      code,
      safeToFallback: true,
      userMessage: "服务繁忙，请稍后再试",
    };
  }

  if (status === 503) {
    return {
      kind: "service_unavailable",
      status,
      code,
      safeToFallback: true,
      userMessage: `${provider} 服务暂时不可用（503），请稍后再试`,
    };
  }

  if (status >= 400 && status < 500) {
    return {
      kind: "bad_request",
      status,
      code,
      safeToFallback: false,
      userMessage: `模型请求参数被拒绝（${status}）`,
    };
  }

  return {
    kind: "server_error",
    status,
    code,
    safeToFallback: false,
    userMessage: `模型请求未完成（${status}）`,
  };
}
