import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// Local development forwards /api to a locally running admin backend, so the browser sees the same same-origin paths as
// the deployed proxy. Set ADMIN_DEV_PROXY_TARGET to point elsewhere.
const devProxyTarget = process.env.ADMIN_DEV_PROXY_TARGET || "http://localhost:5040";

export default defineConfig(({ mode }) => {
  // "localproxy" mode overrides any VITE_ADMIN_API_URL in .env files, so requests stay same-origin and go through the proxy.
  if (mode === "localproxy") process.env.VITE_ADMIN_API_URL = "";
  // The proxy secret is read here, on the server side of the dev server, and added to forwarded requests. It is deliberately
  // not a VITE_ variable, so it is never bundled into the browser code.
  const proxySecret = loadEnv(mode, process.cwd(), "").ADMIN_PROXY_SECRET?.trim() || "";
  return {
    plugins: [react()],
    server: {
      proxy: {
        "/api": {
          target: devProxyTarget,
          changeOrigin: false,
          secure: devProxyTarget.startsWith("https:"),
          configure: (proxy) => {
            proxy.on("proxyReq", (proxyRequest) => {
              if (proxySecret) proxyRequest.setHeader("x-axonlink-proxy-secret", proxySecret);
              else proxyRequest.removeHeader("x-axonlink-proxy-secret");
            });
          },
        },
      },
    },
  };
});
