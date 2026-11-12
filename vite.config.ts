import { reactRouter } from "@react-router/dev/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  server: { host: "0.0.0.0" },
  resolve: { tsconfigPaths: true },
  // Optimize the lazy-loaded charts before they are opened for the first time.
  optimizeDeps: { include: ["recharts"] },
  plugins: [cloudflare({ viteEnvironment: { name: "ssr" } }), tailwindcss(), reactRouter()],
});
