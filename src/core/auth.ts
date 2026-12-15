import type { SupabaseClient, User } from "@supabase/supabase-js";

export interface AuthUser {
  id: string;
  email?: string;
  name?: string;
  avatarUrl?: string;
  provider?: string;
}

function readEnv(key: "VITE_SUPABASE_URL" | "VITE_SUPABASE_ANON_KEY"): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return (env?.[key] || "").trim();
  } catch {
    return "";
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(readEnv("VITE_SUPABASE_URL") && readEnv("VITE_SUPABASE_ANON_KEY"));
}

let cachedClientPromise: Promise<SupabaseClient | null> | undefined;

export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (cachedClientPromise) return cachedClientPromise;
  const url = readEnv("VITE_SUPABASE_URL");
  const anonKey = readEnv("VITE_SUPABASE_ANON_KEY");
  if (!url || !anonKey) {
    return null;
  }
  cachedClientPromise = import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    }),
  );
  return cachedClientPromise;
}

function mapUser(user: User | null | undefined): AuthUser | null {
  if (!user) return null;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  return {
    id: user.id,
    email: user.email,
    name:
      (typeof meta.full_name === "string" && meta.full_name) ||
      (typeof meta.name === "string" && meta.name) ||
      (typeof meta.user_name === "string" && meta.user_name) ||
      user.email?.split("@")[0] ||
      "Altera 用户",
    avatarUrl: typeof meta.avatar_url === "string" ? meta.avatar_url : undefined,
    provider: typeof user.app_metadata?.provider === "string" ? user.app_metadata.provider : "email",
  };
}

export async function getAuthSession(): Promise<AuthUser | null> {
  const client = await getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return mapUser(data.session?.user);
}

export async function getAccessToken(): Promise<string | null> {
  const client = await getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

export function onAuthChange(cb: (user: AuthUser | null) => void): () => void {
  if (!isSupabaseConfigured()) return () => {};
  let disposed = false;
  let unsubscribe: (() => void) | undefined;
  void getSupabaseClient().then((client) => {
    if (disposed || !client) return;
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      cb(mapUser(session?.user));
    });
    unsubscribe = () => data.subscription.unsubscribe();
  });
  return () => {
    disposed = true;
    unsubscribe?.();
  };
}

export async function sendEmailOtp(email: string): Promise<{ error?: string }> {
  const client = await getSupabaseClient();
  if (!client) {
    return {
      error: "尚未配置 Supabase，请在根目录 .env.local 填入 VITE_SUPABASE_URL 和 VITE_SUPABASE_ANON_KEY",
    };
  }
  const clean = email.trim();
  if (!clean || !clean.includes("@")) return { error: "请输入有效的邮箱地址" };
  const { error } = await client.auth.signInWithOtp({
    email: clean,
    options: {
      emailRedirectTo: typeof window !== "undefined" ? window.location.origin : undefined,
    },
  });
  return error ? { error: error.message } : {};
}

export async function verifyEmailOtp(
  email: string,
  token: string,
): Promise<{ user?: AuthUser; error?: string }> {
  const client = await getSupabaseClient();
  if (!client) {
    return { error: "尚未配置 Supabase" };
  }
  const cleanEmail = email.trim();
  const cleanToken = token.trim();
  if (!cleanToken) return { error: "请输入邮箱收到的验证码" };
  const { data, error } = await client.auth.verifyOtp({
    email: cleanEmail,
    token: cleanToken,
    type: "email",
  });
  if (error) return { error: error.message };
  return { user: mapUser(data.user) ?? undefined };
}

export async function signInWithOAuthProvider(
  provider: "github" | "google",
): Promise<{ error?: string }> {
  const client = await getSupabaseClient();
  if (!client) {
    return {
      error: "尚未配置 Supabase，请在根目录 .env.local 配置环境变量后启用第三方登录",
    };
  }
  const { error } = await client.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: typeof window !== "undefined" ? window.location.origin : undefined,
    },
  });
  return error ? { error: error.message } : {};
}

export async function signOutAuth(): Promise<void> {
  const client = await getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}
