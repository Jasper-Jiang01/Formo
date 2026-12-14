import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
export const source = (file) => pathToFileURL("src/" + file).href;
registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith("@core/")) return next(source("core/" + id.slice(6)), ctx);
    if (id.startsWith("@/")) return next(source(id.slice(2)), ctx);
    return next(id, ctx);
  },
});
