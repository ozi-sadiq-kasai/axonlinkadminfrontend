import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Local development forwards /api to a locally running admin backend, so the browser sees the same same-origin paths as
// the deployed proxy. Set ADMIN_DEV_PROXY_TARGET to point elsewhere.
const devProxyTarget = process.env.ADMIN_DEV_PROXY_TARGET || "http://localhost:5040";

export default defineConfig(({ mode }) => {
  // "localproxy" mode overrides any VITE_ADMIN_API_URL in .env files, so requests stay same-origin and go through the proxy.
  if (mode === "localproxy") process.env.VITE_ADMIN_API_URL = "";
  return {
    plugins: [react()],
    server: {
      proxy: {
        "/api": { target: devProxyTarget, changeOrigin: false, secure: devProxyTarget.startsWith("https:") },
      },
    },
  };
});
