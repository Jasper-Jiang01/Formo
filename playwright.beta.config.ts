import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

// Use a built frontend with a dedicated, credential-free server. Never reuse a dev instance.
const baseURL = "http://127.0.0.1:40189";
export default defineConfig({
  ...base,
  workers: 3,
  use: {
    ...base.use,
    baseURL,
    launchOptions: {
      args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"],
    },
  },
  webServer: {
    command: 'env -i PATH="$PATH" HOME="$HOME" ALTERA_API_PORT=40189 ALTERA_SERVE_DIST=1 ALTERA_BETA_TEST_BUILD=1 ALTERA_PLATFORM_ENABLED=1 ALTERA_INVITE_ONLY=1 ALTERA_DEFAULT_TIER=free ALTERA_USAGE_DB=runtime/playwright-beta.sqlite node server/start.ts',
    url: baseURL + "/healthz",
    reuseExistingServer: false,
    timeout: 15_000,
  },
});
