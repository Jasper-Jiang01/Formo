export function serializeRequest(
  endpointPath: string,
  body: unknown,
  headers: Record<string, string>,
) {
  let requestBody: FormData | string = JSON.stringify(body);
  if (endpointPath === "/images/edits") {
    const edit = body as Record<string, unknown>;
    const form = new FormData();
    for (const key of ["model", "prompt", "image", "mask"]) {
      const v = edit?.[key];
      if (typeof v !== "string" || !v) throw new Error("缺少编辑参数");
      if (key === "image" || key === "mask") {
        if (!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(v))
          throw new Error("需使用 PNG 图片和遮罩");
        form.append(
          key,
          new Blob([Uint8Array.from(Buffer.from(v.split(",")[1]!, "base64"))], {
            type: "image/png",
          }),
          key + ".png",
        );
      } else form.append(key, v);
    }
    delete headers["Content-Type"];
    requestBody = form;
  }
  return requestBody;
}
