// Keep request construction and response validators off the local canvas path.
export type ModelClient = typeof import("@core/aiClient.ts");
export let loadedModelClient: ModelClient | undefined;

export async function loadModelClient() {
  try {
    loadedModelClient = await import("@core/aiClient.ts");
    return loadedModelClient;
  } catch (cause) {
    throw new Error("模型模块加载失败，未发送请求。请检查网络后重试", { cause });
  }
}
