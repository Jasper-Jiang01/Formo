import { shareRecord, sharedExample, shareRecipe, type ShareRecipe } from "./shareContract.ts";
import { getAccessToken } from "./auth.ts";
import { trackEvent } from "./telemetry.ts";

async function request(path: string, body?: unknown, signal?: AbortSignal) {
  const token = await getAccessToken();
  const headers: Record<string, string> = {};
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch("/api/v1/shares" + path, {
    method: body ? "POST" : "GET", cache: "no-store", redirect: "error",
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || "分享服务暂不可用");
  return json;
}
export const listShares = async () => shareRecord.array().parse(await request(""));
export const publishShare = async (recipe: ShareRecipe) => {
  const created = shareRecord.parse(await request("", shareRecipe.parse(recipe)));
  trackEvent("share_create");
  return created;
};
export const revokeShare = (id: string) => request("/" + id + "/revoke", {});
export async function loadShare(id: string, signal: AbortSignal) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error("分享链接格式无效");
  return sharedExample.parse(await request("/" + id, undefined, signal));
}
export function shareUrl(id: string) {
  return new URL("/share.html#" + id, location.origin).href;
}
