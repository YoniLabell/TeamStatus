import { defineConfig, devices } from "@playwright/test";

const port = 4179;

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  // הבדיקות חולקות מסד אחד, ולכן רצות ברצף
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 30_000,
  use: {
    baseURL: `http://localhost:${port}`,
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    trace: "retain-on-failure",
    actionTimeout: 7_000,
    navigationTimeout: 10_000,
  },
  projects: [
    { name: "android", use: { ...devices["Pixel 7"] } },
    // ב-WebKit של Playwright אין Web Push, ולכן ההתראות באייפון נבדקות רק במכשיר אמיתי
    // מנוע WebKit של Playwright קרוב לספארי, אבל אינו תחליף לבדיקה באייפון אמיתי
    ...(process.env.E2E_WEBKIT ? [{ name: "iphone", use: { ...devices["iPhone 14"] }, testIgnore: "notifications.spec.ts" }] : []),
  ],
  webServer: {
    // בנייה מלאה מול מסד מקומי נפרד, שנבנה מחדש בכל הרצה
    command: `node tests/e2e/server.mjs ${port}`,
    url: `http://localhost:${port}/api/health`,
    timeout: 120_000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
  },
});
