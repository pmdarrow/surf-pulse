import type { Config } from "@react-router/dev/config";

export default {
  ssr: true,
  future: {
    // Enable Vite 6's Environment API for separate client/server module graphs,
    // improving SSR performance and configurability. Prepares for React Router v8.
    v8_viteEnvironmentApi: true,
  },
} satisfies Config;
