import { createPublicKey, verify, type JsonWebKey, type KeyObject } from "node:crypto";

export interface VerifiedOidcUser {
  sub: string;
  email?: string;
  phone?: string;
  name?: string;
  issuer: string;
}

export interface OidcVerifierConfig {
  issuer: string;
  clientId?: string;
  jwksUri?: string;
}

interface JwkEntry extends JsonWebKey {
  kid?: string;
  use?: string;
  alg?: string;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface JwtClaims {
  sub?: string;
  iss?: string;
  aud?: string | string[];
  azp?: string;
  exp?: number;
  nbf?: number;
  email?: string;
  phone_number?: string;
  name?: string;
  nickname?: string;
}

const JWKS_CACHE_TTL_MS = 10 * 60 * 1000;
const CLOCK_SKEW_SEC = 60;

const ALG_MAP: Record<string, { digest: string; dsaEncoding?: "ieee-p1363" }> = {
  RS256: { digest: "RSA-SHA256" },
  RS384: { digest: "RSA-SHA384" },
  RS512: { digest: "RSA-SHA512" },
  ES256: { digest: "sha256", dsaEncoding: "ieee-p1363" },
  ES384: { digest: "sha384", dsaEncoding: "ieee-p1363" },
  ES512: { digest: "sha512", dsaEncoding: "ieee-p1363" },
};

function decodeBase64Url(segment: string): Buffer {
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  return Buffer.from(padded, "base64");
}

function parseJsonSegment<T>(segment: string): T | null {
  try {
    const parsed = JSON.parse(decodeBase64Url(segment).toString("utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export function resolveOidcVerifierConfig(env: Record<string, string>): OidcVerifierConfig | null {
  const issuer = (
    env.AUTHING_ISSUER ||
    env.OIDC_ISSUER ||
    env.VITE_AUTHING_ISSUER ||
    env.VITE_OIDC_ISSUER ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  if (!issuer) return null;
  const clientId =
    (
      env.AUTHING_CLIENT_ID ||
      env.OIDC_CLIENT_ID ||
      env.VITE_AUTHING_CLIENT_ID ||
      env.VITE_OIDC_CLIENT_ID ||
      ""
    ).trim() || undefined;
  const jwksUri = (env.AUTHING_JWKS_URI || env.OIDC_JWKS_URI || "").trim() || undefined;
  return { issuer, clientId, jwksUri };
}

export function extractBearerToken(authorizationHeader: string | string[] | undefined): string | null {
  const raw = Array.isArray(authorizationHeader) ? authorizationHeader[0] : authorizationHeader;
  if (!raw) return null;
  const match = raw.trim().match(/^Bearer\s+([^\s]+)$/i);
  return match?.[1] || null;
}

export class OidcVerifier {
  private readonly config: OidcVerifierConfig;
  private readonly transport: typeof fetch;
  private cachedJwksUri?: string;
  private cachedKeys: { fetchedAt: number; keys: JwkEntry[] } | undefined;

  constructor(config: OidcVerifierConfig, transport: typeof fetch = fetch) {
    this.config = {
      ...config,
      issuer: config.issuer.replace(/\/+$/, ""),
    };
    this.cachedJwksUri = config.jwksUri;
    this.transport = transport;
  }

  private async resolveJwksUri(): Promise<string> {
    if (this.cachedJwksUri) return this.cachedJwksUri;
    const discoveryUrl = `${this.config.issuer}/.well-known/openid-configuration`;
    const res = await this.transport(discoveryUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`OIDC discovery failed (${res.status})`);
    }
    const doc = (await res.json()) as { jwks_uri?: string };
    if (!doc.jwks_uri) {
      throw new Error("OIDC discovery missing jwks_uri");
    }
    this.cachedJwksUri = doc.jwks_uri;
    return doc.jwks_uri;
  }

  private async loadJwks(forceRefresh = false): Promise<JwkEntry[]> {
    if (
      !forceRefresh &&
      this.cachedKeys &&
      Date.now() - this.cachedKeys.fetchedAt < JWKS_CACHE_TTL_MS
    ) {
      return this.cachedKeys.keys;
    }
    const uri = await this.resolveJwksUri();
    const res = await this.transport(uri, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`JWKS fetch failed (${res.status})`);
    }
    const body = (await res.json()) as { keys?: JwkEntry[] };
    const keys = Array.isArray(body.keys) ? body.keys : [];
    this.cachedKeys = { fetchedAt: Date.now(), keys };
    return keys;
  }

  private async findKey(kid: string | undefined): Promise<KeyObject | null> {
    const pick = (keys: JwkEntry[]) => {
      const signing = keys.filter((k) => !k.use || k.use === "sig");
      if (kid) return signing.find((k) => k.kid === kid) ?? null;
      return signing.length === 1 ? signing[0]! : null;
    };
    let entry = pick(await this.loadJwks(false));
    if (!entry) {
      entry = pick(await this.loadJwks(true));
    }
    if (!entry) return null;
    return createPublicKey({ key: entry, format: "jwk" });
  }

  async verifyBearer(token: string, nowSec = Math.floor(Date.now() / 1000)): Promise<VerifiedOidcUser> {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new Error("无效的登录令牌格式");
    }
    const header = parseJsonSegment<JwtHeader>(parts[0]);
    const claims = parseJsonSegment<JwtClaims>(parts[1]);
    if (!header?.alg || !claims) {
      throw new Error("无法解析登录令牌");
    }
    const algSpec = ALG_MAP[header.alg];
    if (!algSpec) {
      throw new Error(`不支持的令牌签名算法: ${header.alg}`);
    }

    const key = await this.findKey(header.kid);
    if (!key) {
      throw new Error("未找到匹配的 JWKS 验签公钥");
    }

    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, "utf8");
    const signature = decodeBase64Url(parts[2]);
    const validSig = verify(
      algSpec.digest,
      signingInput,
      algSpec.dsaEncoding ? { key, dsaEncoding: algSpec.dsaEncoding } : key,
      signature,
    );
    if (!validSig) {
      throw new Error("登录令牌签名校验失败");
    }

    const claimIss = typeof claims.iss === "string" ? claims.iss.replace(/\/+$/, "") : "";
    if (!claimIss || claimIss !== this.config.issuer) {
      throw new Error("登录令牌签发方不匹配");
    }
    if (typeof claims.exp !== "number" || claims.exp + CLOCK_SKEW_SEC < nowSec) {
      throw new Error("登录令牌已过期，请重新登录");
    }
    if (typeof claims.nbf === "number" && claims.nbf - CLOCK_SKEW_SEC > nowSec) {
      throw new Error("登录令牌尚未生效");
    }
    if (this.config.clientId) {
      const audList = Array.isArray(claims.aud)
        ? claims.aud
        : typeof claims.aud === "string"
          ? [claims.aud]
          : [];
      const audMatch =
        audList.includes(this.config.clientId) || claims.azp === this.config.clientId;
      if (audList.length > 0 && !audMatch) {
        throw new Error("登录令牌受众 (aud) 不匹配当前应用");
      }
    }
    if (typeof claims.sub !== "string" || !claims.sub.trim()) {
      throw new Error("登录令牌缺少用户标识 (sub)");
    }

    return {
      sub: claims.sub.trim(),
      email: typeof claims.email === "string" ? claims.email : undefined,
      phone: typeof claims.phone_number === "string" ? claims.phone_number : undefined,
      name:
        (typeof claims.nickname === "string" && claims.nickname) ||
        (typeof claims.name === "string" && claims.name) ||
        undefined,
      issuer: claimIss,
    };
  }
}

export function createOidcVerifier(
  env: Record<string, string>,
  transport: typeof fetch = fetch,
): OidcVerifier | null {
  const config = resolveOidcVerifierConfig(env);
  if (!config) return null;
  return new OidcVerifier(config, transport);
}
