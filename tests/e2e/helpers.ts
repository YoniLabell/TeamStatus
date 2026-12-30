import { expect, type Page } from "@playwright/test";
import { addDays, todayInIsrael } from "../../src/shared/dates";

export const PASSWORD = "local-demo-only";
export const inDays = (n: number) => addDays(todayInIsrael(), n);

export async function signIn(page: Page, user: string, password = PASSWORD) {
  await page.getByLabel("שם משתמש").fill(user);
  await page.getByLabel("סיסמה", { exact: true }).fill(password);
  await page.getByRole("button", { name: "כניסה" }).click();
}

export async function signOut(page: Page) {
  await page.goto("/account");
  await page.getByRole("button", { name: "יציאה מהחשבון" }).click();
  await expect(page.getByRole("heading", { name: "כניסה" })).toBeVisible();
}

export async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, page.url()).toBeLessThanOrEqual(0);
}
