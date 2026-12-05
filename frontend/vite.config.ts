import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const { API_PROXY_TARGET } = loadEnv(mode, process.cwd(), "");
  const localServer = {
    host: "localhost",
    port: 3000,
    strictPort: true,
    proxy: { "/api": API_PROXY_TARGET || "http://127.0.0.1:8088" },
  };

  return {
    plugins: [react()],
    server: localServer,
    preview: localServer,
  };
});
