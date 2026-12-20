// A single Node bundle can run on the existing Formo image without rebuilding the site.
import { build } from "vite";
import { copyFile } from "node:fs/promises";
await build({
  configFile: false,
  envDir: false,
  plugins: [
    {
      name: "normalize-terminal-escapes",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/qrcode-terminal/lib/main.js")) return code.replaceAll("\\033", "\\x1b");
      },
    },
  ],
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: "server/ops/main.mjs",
    target: "node22",
    minify: false,
    outDir: "runtime/ops-package",
    emptyOutDir: false,
    rolldownOptions: { output: { entryFileNames: "formo-ops.mjs" } },
  },
});
await copyFile(
  "node_modules/qrcode-terminal/LICENSE",
  "runtime/ops-package/qrcode-terminal.LICENSE",
);
await copyFile("deploy/ops/docker.sh", "runtime/ops-package/docker.sh");
