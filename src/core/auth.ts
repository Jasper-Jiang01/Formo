import { sha256Bytes } from "./sha256.ts";

export interface AuthUser {
  id: string;
  email?: string;
  phone?: string;
  name?: string;
  avatarUrl?: string;
  provider?: string;
}

export type OidcLoginChannel = "unified" | "wechat" | "phone" | "qq";

export interface OidcConfig {
  issuer: string;
  clientId: string;
  redirectUri: string;
  scope: string;
}

interface OidcDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  end_session_endpoint?: string;
}

interface StoredSession {
  accessToken: string;
  idToken?: string;
  refreshToken?: string;
  expiresAt: number;
  user: AuthUser;
}

interface OidcTransaction {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectUri: string;
  issuer: string;
  tokenEndpoint: string;
  userinfoEndpoint?: string;
  channel: OidcLoginChannel;
  createdAt: number;
}

const SESSION_STORAGE_KEY = "altera_auth_session_v1";
const TX_STORAGE_KEY = "altera_oidc_tx_v1";
const TX_TTL_MS = 10 * 60 * 1000;

const listeners = new Set<(user: AuthUser | null) => void>();
let cachedDiscovery: { issuer: string; doc: OidcDiscovery } | undefined;
interface LoginResult {
  error?: string;
  errorCode?: string;
  retryChannel?: OidcLoginChannel;
}

interface CallbackResult extends LoginResult {
  user?: AuthUser;
  handled: boolean;
}

let inflightCallback: Promise<CallbackResult> | undefined;

function readEnv(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return (env?.[key] || "").trim();
  } catch {
    return "";
  }
}

export function getAuthConfig(): OidcConfig | null {
  const issuer = (readEnv("VITE_AUTHING_ISSUER") || readEnv("VITE_OIDC_ISSUER")).replace(/\/+$/, "");
  const clientId = readEnv("VITE_AUTHING_CLIENT_ID") || readEnv("VITE_OIDC_CLIENT_ID");
  if (!issuer || !clientId) return null;
  const fallbackRedirect =
    typeof window !== "undefined" ? `${window.location.origin}/` : "http://127.0.0.1:5179/";
  const redirectUri =
    readEnv("VITE_AUTHING_REDIRECT_URI") || readEnv("VITE_OIDC_REDIRECT_URI") || fallbackRedirect;
  const scope =
    readEnv("VITE_AUTHING_SCOPE") ||
    readEnv("VITE_OIDC_SCOPE") ||
    "openid profile email phone offline_access";
  return { issuer, clientId, redirectUri, scope };
}

export function isAuthConfigured(): boolean {
  return getAuthConfig() !== null;
}

function notifyListeners(user: AuthUser | null) {
  for (const cb of listeners) {
    try {
      cb(user);
    } catch {
      // Ignore subscriber errors
    }
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function sha256Base64Url(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await sha256Bytes(data);
  return bytesToBase64Url(digest);
}

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function mapClaimsToUser(
  claims: Record<string, unknown>,
  fallbackProvider?: string,
): AuthUser | null {
  const sub = typeof claims.sub === "string" ? claims.sub.trim() : "";
  if (!sub) return null;
  const email = typeof claims.email === "string" && claims.email.trim() ? claims.email.trim() : undefined;
  const phone =
    (typeof claims.phone_number === "string" && claims.phone_number.trim()) ||
    (typeof claims.phone === "string" && claims.phone.trim()) ||
    undefined;
  const name =
    (typeof claims.nickname === "string" && claims.nickname.trim()) ||
    (typeof claims.name === "string" && claims.name.trim()) ||
    (typeof claims.preferred_username === "string" && claims.preferred_username.trim()) ||
    (typeof claims.username === "string" && claims.username.trim()) ||
    (phone ? `${phone.slice(0, 3)}****${phone.slice(-4)}` : undefined) ||
    email?.split("@")[0] ||
    "Formo 用户";
  const avatarUrl =
    (typeof claims.picture === "string" && claims.picture.trim()) ||
    (typeof claims.photo === "string" && claims.photo.trim()) ||
    undefined;
  return {
    id: sub,
    email,
    phone,
    name,
    avatarUrl,
    provider: fallbackProvider || "authing",
  };
}

function readStoredSession(): StoredSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (!parsed?.accessToken || !parsed?.user?.id || typeof parsed.expiresAt !== "number") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredSession(session: StoredSession | null) {
  if (typeof window === "undefined") return;
  try {
    if (!session) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function readTransaction(): OidcTransaction | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(TX_STORAGE_KEY);
    if (!raw) return null;
    const tx = JSON.parse(raw) as OidcTransaction;
    if (!tx?.state || !tx?.codeVerifier || !tx?.tokenEndpoint) return null;
    if (Date.now() - tx.createdAt > TX_TTL_MS) {
      window.sessionStorage.removeItem(TX_STORAGE_KEY);
      return null;
    }
    return tx;
  } catch {
    return null;
  }
}

function writeTransaction(tx: OidcTransaction | null) {
  if (typeof window === "undefined") return;
  try {
    if (!tx) window.sessionStorage.removeItem(TX_STORAGE_KEY);
    else window.sessionStorage.setItem(TX_STORAGE_KEY, JSON.stringify(tx));
  } catch {
    // Ignore sessionStorage failures
  }
}

async function fetchDiscovery(issuer: string): Promise<OidcDiscovery> {
  const cleanIssuer = issuer.replace(/\/+$/, "");
  if (cachedDiscovery && cachedDiscovery.issuer === cleanIssuer) {
    return cachedDiscovery.doc;
  }
  const url = `${cleanIssuer}/.well-known/openid-configuration`;
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!res.ok) {
    throw new Error("登录服务暂时不可用，请稍后重试");
  }
  const doc = (await res.json()) as OidcDiscovery;
  if (!doc.authorization_endpoint || !doc.token_endpoint) {
    throw new Error("登录服务配置暂未就绪，请稍后重试");
  }
  cachedDiscovery = { issuer: cleanIssuer, doc };
  return doc;
}

export function buildOidcAuthorizeUrl(params: {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  channel?: OidcLoginChannel;
  prompt?: "login" | "select_account" | "consent" | "none";
}): string {
  const url = new URL(params.authorizationEndpoint);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", params.scope);
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (params.prompt) {
    url.searchParams.set("prompt", params.prompt);
  }
  if (params.channel && params.channel !== "unified") {
    url.searchParams.set("login_hint", params.channel);
  }
  return url.toString();
}

export async function startOidcLogin(
  channel: OidcLoginChannel = "unified",
  signal?: AbortSignal,
  options?: { prompt?: "login" | "select_account" | "consent" | "none" },
): Promise<LoginResult> {
  const config = getAuthConfig();
  if (!config) {
    return {
      error: "当前版本暂未开通在线登录，你可以直接在本机免费体验混搭与导出",
    };
  }
  try {
    const discovery = await fetchDiscovery(config.issuer);
    const state = randomBase64Url(24);
    const nonce = randomBase64Url(24);
    const codeVerifier = randomBase64Url(48);
    const codeChallenge = await sha256Base64Url(codeVerifier);

    // The user may have left the login page while discovery was pending.
    if (signal?.aborted) return {};
    writeTransaction({
      state,
      nonce,
      codeVerifier,
      redirectUri: config.redirectUri,
      issuer: config.issuer,
      tokenEndpoint: discovery.token_endpoint,
      userinfoEndpoint: discovery.userinfo_endpoint,
      channel,
      createdAt: Date.now(),
    });

    const authorizeUrl = buildOidcAuthorizeUrl({
      authorizationEndpoint: discovery.authorization_endpoint,
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      scope: config.scope,
      state,
      nonce,
      codeChallenge,
      channel,
      // Always prompt for fresh login so switching accounts never silently reuses the prior IdP SSO cookie.
      prompt: options?.prompt ?? "login",
    });
    window.location.assign(authorizeUrl);
    return {};
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "启动登录失败，请检查网络连接",
      retryChannel: channel,
    };
  }
}

async function fetchUserInfo(
  userinfoEndpoint: string | undefined,
  accessToken: string,
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  if (!userinfoEndpoint) return null;
  try {
    const res = await fetch(userinfoEndpoint, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    return data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function cleanCallbackQueryFromUrl() {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("code");
    url.searchParams.delete("state");
    url.searchParams.delete("session_state");
    url.searchParams.delete("error");
    url.searchParams.delete("error_description");
    window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
  } catch {
    // Ignore history replace failures
  }
}

export function hasOidcCallbackParams(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.has("code") || params.has("error");
}

export async function handleOidcCallback(signal?: AbortSignal): Promise<CallbackResult> {
  if (typeof window === "undefined") return { handled: false };
  if (inflightCallback) return inflightCallback;
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  const oauthError = params.get("error");
  const oauthErrorDesc = params.get("error_description");

  if (!code && !oauthError) return { handled: false };

  const tx = readTransaction();
  // Consume the single-use callback before the network wait so leaving the
  // screen cannot replay the code or clear a newer transaction on return.
  cleanCallbackQueryFromUrl();
  writeTransaction(null);
  inflightCallback = (async () => {
    try {
      if (oauthError) {
        return {
          handled: true,
          errorCode: oauthError,
          retryChannel: /^(temporarily_unavailable|server_error)$/.test(oauthError) ? tx?.channel : undefined,
          error: oauthErrorDesc || `登录未完成 (${oauthError})`,
        };
      }
      const config = getAuthConfig();
      if (!config || !tx) {
        return { handled: true, error: "登录会话已失效，请重新发起登录" };
      }
      if (!state || state !== tx.state) {
        return { handled: true, error: "登录状态校验超时，请重新点击登录" };
      }

      const body = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: config.clientId,
        code: code!,
        redirect_uri: tx.redirectUri,
        code_verifier: tx.codeVerifier,
      });
      const tokenRes = await fetch(tx.tokenEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        cache: "no-store",
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
      });
      const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        id_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };

      if (signal?.aborted) return { handled: true };
      if (!tokenRes.ok || !tokenJson.access_token) {
        return {
          handled: true,
          errorCode: tokenJson.error,
          retryChannel: tokenRes.status >= 500 ? tx.channel : undefined,
          error:
            tokenJson.error_description ||
            tokenJson.error ||
            `换取登录令牌失败 (${tokenRes.status})`,
        };
      }

      const idClaims = tokenJson.id_token ? decodeJwtPayload(tokenJson.id_token) : null;
      const infoClaims = await fetchUserInfo(tx.userinfoEndpoint, tokenJson.access_token, signal);
      if (signal?.aborted) return { handled: true };
      const mergedClaims = { ...(idClaims || {}), ...(infoClaims || {}) };
      const user = mapClaimsToUser(mergedClaims, tx.channel === "unified" ? "authing" : tx.channel);
      if (!user) {
        return { handled: true, error: "登录成功但无法解析用户信息" };
      }

      const expiresInSec =
        typeof tokenJson.expires_in === "number" && tokenJson.expires_in > 0
          ? tokenJson.expires_in
          : 3600;
      const session: StoredSession = {
        accessToken: tokenJson.access_token,
        idToken: tokenJson.id_token,
        refreshToken: tokenJson.refresh_token,
        expiresAt: Date.now() + expiresInSec * 1000,
        user,
      };
      writeStoredSession(session);
      notifyListeners(user);
      return { handled: true, user };
    } catch (err) {
      if (signal?.aborted) return { handled: true };
      return {
        handled: true,
        retryChannel: tx?.channel,
        error: err instanceof Error ? err.message : "处理登录回调失败",
      };
    }
  })().finally(() => {
    inflightCallback = undefined;
  });

  return inflightCallback;
}

let inflightRefresh: Promise<StoredSession | null> | null = null;

async function refreshSessionIfNeeded(session: StoredSession): Promise<StoredSession | null> {
  const skewMs = 60 * 1000;
  if (session.expiresAt > Date.now() + skewMs) {
    return session;
  }
  if (inflightRefresh) return inflightRefresh;
  const config = getAuthConfig();
  if (!config || !session.refreshToken) {
    writeStoredSession(null);
    notifyListeners(null);
    return null;
  }
  inflightRefresh = (async () => {
    try {
      const discovery = await fetchDiscovery(config.issuer);
      const body = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: config.clientId,
        refresh_token: session.refreshToken!,
      });
      const res = await fetch(discovery.token_endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        writeStoredSession(null);
        notifyListeners(null);
        return null;
      }
      const json = (await res.json()) as {
        access_token?: string;
        id_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (!json.access_token) {
        writeStoredSession(null);
        notifyListeners(null);
        return null;
      }
      const next: StoredSession = {
        accessToken: json.access_token,
        idToken: json.id_token || session.idToken,
        refreshToken: json.refresh_token || session.refreshToken,
        expiresAt: Date.now() + (json.expires_in || 3600) * 1000,
        user: session.user,
      };
      writeStoredSession(next);
      return next;
    } catch {
      return session.expiresAt > Date.now() ? session : null;
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
}

export async function getAuthSession(): Promise<AuthUser | null> {
  if (hasOidcCallbackParams()) {
    const result = await handleOidcCallback();
    if (result.user) return result.user;
  }
  const stored = readStoredSession();
  if (!stored) return null;
  const valid = await refreshSessionIfNeeded(stored);
  return valid?.user ?? null;
}

export async function getAccessToken(): Promise<string | null> {
  const stored = readStoredSession();
  if (!stored) return null;
  const valid = await refreshSessionIfNeeded(stored);
  if (!valid) return null;
  // Prefer JWT access_token; if access_token is opaque, fall back to id_token for JWKS verification.
  if (valid.accessToken.split(".").length === 3) {
    return valid.accessToken;
  }
  return valid.idToken || valid.accessToken;
}

export function onAuthChange(cb: (user: AuthUser | null) => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SESSION_STORAGE_KEY || e.key === null) {
      cb(readStoredSession()?.user ?? null);
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(cb);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export async function signOutAuth(): Promise<void> {
  writeTransaction(null);
  writeStoredSession(null);
  notifyListeners(null);
}
