import { reactRouter } from "@react-router/dev/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vite";

const historyTrace = {
  name: "history-scroll-trace",
  apply: "serve" as const,
  configureServer(server: import("vite").ViteDevServer) {
    const file = join(tmpdir(), "surf-pulse-history-trace.ndjson");
    server.middlewares.use("/__history-scroll-trace", async (request, response) => {
      if (request.method !== "POST") {
        response.writeHead(405).end();
        return;
      }
      try {
        let body = "";
        for await (const chunk of request) {
          body += chunk.toString();
          if (body.length > 512_000) {
            response.writeHead(413).end();
            return;
          }
        }
        const events: unknown = JSON.parse(body);
        if (!Array.isArray(events)) {
          response.writeHead(400).end();
          return;
        }
        await appendFile(file, events.map((event) => JSON.stringify(event)).join("\n") + "\n");
        response.writeHead(204).end();
      } catch {
        response.writeHead(400).end();
      }
    });
  },
};

export default defineConfig({
  server: { host: "0.0.0.0" },
  resolve: { tsconfigPaths: true },
  // Optimize the lazy-loaded charts before they are opened for the first time.
  optimizeDeps: { include: ["recharts"] },
  plugins: [
    historyTrace,
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    tailwindcss(),
    reactRouter(),
  ],
});
