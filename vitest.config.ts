import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { nativeScryptAlias } from "./build/native-scrypt.ts";

export default defineConfig({
  resolve: { alias: nativeScryptAlias },
  plugins: [
    cloudflareTest(async () => ({
      // מסד זמני בזיכרון. הבדיקות אינן נוגעות במסד הפיתוח או ב-production.
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          BETTER_AUTH_SECRET: "test-only-secret-test-only-secret-000",
          TEST_MIGRATIONS: await readD1Migrations(
            fileURLToPath(new URL("./migrations", import.meta.url)),
          ),
        },
      },
    })),
  ],
  test: {
    include: ["tests/{unit,worker}/**/*.test.ts"],
    setupFiles: ["./tests/worker/setup.ts"],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
