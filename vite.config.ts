import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: "public-assets",
  resolve: {
    alias: {
      "@core": path.resolve(import.meta.dirname, "src/core"),
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5179,
    proxy: {
      "/api/llm": {
        target: "http://127.0.0.1:11440",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api\/llm/, "/v1/chat/completions"),
      },
    },
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
});
