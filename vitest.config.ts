import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: false,
    projects: [
      {
        test: {
          name: "node",
          environment: "node",
          include: [
            "packages/*/src/**/*.test.ts",
            "apps/api/src/**/*.test.ts"
          ]
        }
      },
      {
        resolve: {
          alias: {
            "@": path.resolve(import.meta.dirname, "apps/web/src")
          }
        },
        test: {
          name: "web",
          environment: "jsdom",
          setupFiles: ["./apps/web/src/test-setup.ts"],
          include: ["apps/web/src/**/*.test.{ts,tsx}"]
        }
      }
    ]
  }
});
