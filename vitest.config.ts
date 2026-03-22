import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    setupFiles: ["./lib/scrapers/__tests__/setup.ts"],
    onConsoleLog: () => false,
  },
});
