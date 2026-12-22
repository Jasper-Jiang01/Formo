// Run only the audit reproduction against an existing local dev server. Model traffic is intercepted.
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: "quote-b82224a.spec.ts",
  outputDir: "../../runtime/audit-b82224a/quote",
  use: {
    baseURL: "http://127.0.0.1:5179",
    serviceWorkers: "block",
    viewport: { width: 1440, height: 900 },
  },
});
