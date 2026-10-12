import { createRequestHandler, RouterContextProvider } from "react-router";
import { cloudflareContext } from "@/lib/cloudflare-context";

// Initialize React Router to handle requests using the compiled app bundle
const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE
);

// Cloudflare Workers entry point
export default {
  async fetch(request, env, ctx) {
    // Pass Cloudflare bindings to React Router loaders/actions via context
    // request.cf.timezone is inferred from user's IP (undefined in local dev)
    const timezone = (request.cf?.timezone as string) || "UTC";
    const context = new RouterContextProvider();
    context.set(cloudflareContext, { env, ctx, timezone });
    return requestHandler(request, context);
  },
} satisfies ExportedHandler<Env>;
