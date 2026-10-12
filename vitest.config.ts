import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    setupFiles: ["./lib/scrapers/__tests__/setup.ts"],
    onConsoleLog: () => false,
  },
});
