import { AxeBuilder } from "@axe-core/playwright";
import { createECDH } from "node:crypto";
import { expect, test } from "@playwright/test";
import { expectNoSideScroll, signIn } from "./helpers";

// הדפדפן המצומצם של Playwright חוסם התראות תמיד, ולכן נדרש Chromium מלא
test.use({ channel: "chromium" });

test("התראות: הגדרה, הפעלה, הצגה, לחיצה וכיבוי", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["notifications", "clipboard-read", "clipboard-write"], { origin: baseURL });
  // לבדיקה אין גישה לשירות ההתראות האמיתי, ולכן רק ההרשמה אליו מדומה. ה-service worker, השרת והמסד אמיתיים.
  await page.addInitScript(() => {
    const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
    const encode = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    let active = sessionStorage.getItem("fake-push") === "1";
    const set = (on: boolean) => {
      active = on;
      sessionStorage.setItem("fake-push", on ? "1" : "0");
    };
    const subscription = {
      options: { applicationServerKey: null },
      toJSON: () => ({
        endpoint: "https://fcm.googleapis.com/send/e2e",
        keys: { p256dh: encode(new Uint8Array([4, ...bytes(64)])), auth: encode(bytes(16)) },
      }),
      unsubscribe: () => Promise.resolve((set(false), true)),
    };
    Object.assign(PushManager.prototype, {
      subscribe: () => Promise.resolve((set(true), subscription)),
      getSubscription: () => Promise.resolve(active ? subscription : null),
    });
  });
  await page.route("**/api/push/test", (route) => route.fulfill({ json: { ok: true } }));
  // לפני ההגדרה: מנהל רואה מה חסר, ומעתיק מפתח תקין. באותו חיבור, כי מספר הכניסות בדקה מוגבל
  const config = "**/api/push";
  await page.route(config, (route) => route.fulfill({ json: { publicKey: null, missing: ["database", "key"] } }));
  await page.goto("/account");
  await signIn(page, "admin");
  await expect(page.getByRole("heading", { name: "כניסה" })).toHaveCount(0);
  await page.goto("/account");
  await expect(page.getByText("חסר עדכון של מסד הנתונים")).toBeVisible();
  await page.getByRole("button", { name: "יצירת מפתח והעתקה" }).click();
  await expect(page.getByText("המפתח הועתק")).toBeVisible();
  const [publicKey, privateKey] = (await page.evaluate(() => navigator.clipboard.readText())).split(".");
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(privateKey!, "base64url");
  expect(ecdh.getPublicKey("base64url")).toBe(publicKey);
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 568 });
  await expectNoSideScroll(page);
  await page.setViewportSize({ width: 412, height: 839 });

  // אחרי ההגדרה
  await page.unroute(config);
  await page.reload();
  await page.getByRole("button", { name: "הפעלת התראות" }).click();
  await expect(page.getByText("נשלחה התראת ניסיון")).toBeVisible();
  await expect(page.getByRole("button", { name: "כיבוי התראות" })).toBeVisible();
  await expectNoSideScroll(page);
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);

  // ה-service worker האמיתי מציג את ההתראה, ואינו שומר דבר
  const cdp = await context.newCDPSession(page);
  const registrationId = new Promise<string>((resolve) =>
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      if (registrations[0]) resolve(registrations[0].registrationId);
    }),
  );
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: baseURL!,
    registrationId: await registrationId,
    data: JSON.stringify({ title: "בקשה חדשה", body: "יש בקשה חדשה שממתינה לאישור", url: "/manage", tag: "t" }),
  });
  const shown = () =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return (await registration.getNotifications()).map((n) => [n.title, n.body, (n.data as { url: string }).url]);
    });
  await expect.poll(shown).toEqual([["בקשה חדשה", "יש בקשה חדשה שממתינה לאישור", "/manage"]]);
  expect(await page.evaluate(() => caches.keys())).toEqual([]);

  // נשמר אחרי טעינה מחדש, ונעלם בכיבוי
  await page.reload();
  await page.getByRole("button", { name: "כיבוי התראות" }).click();
  await expect(page.getByRole("button", { name: "הפעלת התראות" })).toBeVisible();
});
