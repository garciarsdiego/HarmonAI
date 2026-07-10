import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "html"],
      reportsDirectory: "./coverage",
      include: ["src/lib/**/*.ts", "src/store/**/*.ts", "src/hooks/**/*.ts", "src/app/api/**/*.ts"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/test/**", "src/**/types.ts"],
      thresholds: {
        global: {
          branches: 45,
          functions: 55,
          lines: 60,
          statements: 55,
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
    },
  },
});
