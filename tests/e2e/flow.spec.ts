import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { expectNoSideScroll, inDays, signIn, signOut } from "./helpers";

// כל פרויקט (דפדפן) משתמש בתאריכים משלו, כי המסד משותף
const base = (project: string) => (project === "iphone" ? 60 : 40);

test("הזרימה המרכזית: הגשה, עריכה, דחייה, וצפייה בהחלטה", async ({ page }, info) => {
  const start = inDays(base(info.project.name));
  const end = inDays(base(info.project.name) + 1);
  await page.goto("/");
  await signIn(page, "noa");
  await page.getByRole("link", { name: "בקשה חדשה" }).click();
  await expect(page.getByRole("heading", { name: "בקשה חדשה" })).toBeFocused();

  // ולידציה: איחור בלי שעה וסיבה
  await page.getByRole("button", { name: "שליחת הבקשה" }).click();
  await expect(page.getByText("יש להזין שעת הגעה צפויה")).toBeVisible();
  await expect(page.getByLabel("שעת הגעה צפויה")).toBeFocused();

  await page.getByRole("radio", { name: "חופשה" }).check();
  await page.getByLabel("מתאריך").fill(start);
  await page.getByLabel("עד תאריך (כולל)").fill(end);
  await page.getByLabel("סיבה קצרה").fill("חתונה של אחותי");
  await expectNoSideScroll(page);
  await page.getByRole("button", { name: "שליחת הבקשה" }).click();
  await expect(page.getByText("הבקשה נשמרה וממתינה לאישור")).toBeVisible();
  await expect(page.getByText("ממתין לאישור", { exact: true })).toBeVisible();
  const url = page.url();
  expect(url).toMatch(/\/requests\/[\w-]{36}$/);

  await page.getByRole("link", { name: "עריכה" }).click();
  await page.getByLabel("סיבה קצרה").fill("חתונה של אחותי בצפון");
  await page.getByRole("button", { name: "שמירת השינויים" }).click();
  await expect(page.getByText("הבקשה נערכה")).toBeVisible();
  await signOut(page);

  // מנהלת נכנסת ישירות לקישור הפנימי, מתחברת וחוזרת אליו
  await page.goto(url);
  await expect(page).toHaveURL(/\/login\?next=/);
  await signIn(page, "dana");
  await expect(page).toHaveURL(url);
  await page.getByLabel("הערה למגיש").fill("אין כיסוי בתאריכים האלה");
  await page.getByRole("button", { name: "דחייה" }).click();
  await expect(page.getByRole("heading", { name: "הבקשה נדחתה" })).toBeVisible();
  await expect(page.getByRole("button", { name: "אישור" })).toHaveCount(0);
  await signOut(page);

  await page.goto(url);
  await signIn(page, "noa");
  await expect(page.locator(".decision")).toContainText("אין כיסוי בתאריכים האלה");
  await expect(page.locator(".decision")).toContainText("דנה כהן");
  await expect(page.getByRole("link", { name: "עריכה" })).toHaveCount(0);
});

test("שני מנהלים: השני מקבל הודעה ורואה את ההחלטה שהתקבלה", async ({ browser, baseURL }, info) => {
  const open = async (user: string) => {
    const page = await (await browser.newContext({ ...info.project.use, baseURL })).newPage();
    await page.goto("/login");
    await signIn(page, user);
    await expect(page.getByRole("heading", { name: /^(שלום|ניהול בקשות)/ })).toBeVisible();
    return page;
  };
  const employee = await open("yossi");
  await employee.goto("/requests/new");
  await employee.getByRole("radio", { name: "יציאה מוקדמת" }).check();
  await employee.getByLabel("תאריך").fill(inDays(base(info.project.name)));
  await employee.getByLabel("שעת יציאה מבוקשת").fill("15:00");
  await employee.getByLabel("סיבה קצרה").fill("רופא");
  await employee.getByRole("button", { name: "שליחת הבקשה" }).click();
  await expect(employee.getByText("יציאה ב־15:00")).toBeVisible();

  const [first, second] = [await open("dana"), await open("amir")];
  for (const page of [first, second]) {
    await page.goto(employee.url());
    await expect(page.getByRole("button", { name: "אישור" })).toBeVisible();
  }
  await first.getByRole("button", { name: "אישור" }).click();
  await expect(first.getByRole("heading", { name: "הבקשה אושרה" })).toBeVisible();
  await second.getByRole("button", { name: "דחייה" }).click();
  await expect(second.getByText("הבקשה השתנתה בינתיים")).toBeVisible();
  await expect(second.getByRole("heading", { name: "הבקשה אושרה" })).toBeVisible();
});

test("ניתוק רשת: הבקשה אינה מוצגת כשמורה, וניסיון חוזר אינו יוצר כפילות", async ({ page, context }, info) => {
  await page.goto("/requests/new");
  await signIn(page, "rana");
  await page.getByRole("radio", { name: "חופשה" }).check();
  await page.getByLabel("מתאריך").fill(inDays(base(info.project.name)));
  await page.getByLabel("סיבה קצרה").fill("מנוחה");

  await context.setOffline(true);
  await expect(page.getByText("אין חיבור לאינטרנט")).toBeVisible();
  await page.getByRole("button", { name: "שליחת הבקשה" }).click();
  await expect(page.getByText("לא התקבל אישור מהשרת")).toBeVisible();
  await expect(page).toHaveURL(/\/requests\/new$/);
  await context.setOffline(false);

  // השרת שומר, אבל התשובה אובדת בדרך
  await page.route("**/api/requests", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await page.getByRole("button", { name: "שליחת הבקשה" }).click();
  await expect(page.getByText("לא התקבל אישור מהשרת")).toBeVisible();
  await page.unroute("**/api/requests");
  await page.getByRole("button", { name: "שליחת הבקשה" }).click();
  await expect(page.getByText("הבקשה נשמרה וממתינה לאישור")).toBeVisible();

  await page.goto(`/requests?type=vacation&from=${inDays(base(info.project.name))}&to=${inDays(base(info.project.name))}`);
  await expect(page.locator(".request-card")).toHaveCount(1);

  await page.locator(".request-card").click();
  await page.getByRole("button", { name: "ביטול הבקשה" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "ביטול הבקשה" }).click();
  await expect(page.getByText("בוטל", { exact: true })).toBeVisible();
});

test("אדמין: יצירת משתמש, סיסמה זמנית, החלפה חובה והשבתה", async ({ page, browser, baseURL }, info) => {
  const name = `עובד חדש ${info.project.name}`;
  await page.goto("/admin/users");
  await signIn(page, "admin");
  await page.getByRole("button", { name: "משתמש חדש" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("שם", { exact: true }).fill(name);
  await dialog.getByLabel("שם משתמש").fill(`new-${info.project.name}`);
  await dialog.getByLabel("מחלקה").selectOption({ label: "שטח" });
  await dialog.getByRole("button", { name: "יצירת משתמש" }).click();
  const temporary = (await dialog.locator("code").textContent())!;
  await expectNoSideScroll(page);
  await dialog.getByRole("button", { name: "סגירה" }).click();

  const user = await (await browser.newContext({ ...info.project.use, baseURL })).newPage();
  await user.goto("/requests");
  await signIn(user, `new-${info.project.name}`, temporary);
  await expect(user.getByRole("heading", { name: "בחירת סיסמה חדשה" })).toBeVisible();
  await user.getByLabel("הסיסמה הזמנית").fill(temporary);
  await user.getByLabel("סיסמה חדשה", { exact: true }).fill("my-own-password-1");
  await user.getByLabel("הסיסמה החדשה שוב").fill("my-own-password-1");
  await user.getByRole("button", { name: "החלפת סיסמה" }).click();
  await expect(user.getByRole("heading", { name: "הבקשות שלי" })).toBeVisible();

  await page.getByRole("button", { name: `עריכה: ${name}` }).click();
  await dialog.getByLabel("משתמש פעיל").uncheck();
  await dialog.getByRole("button", { name: "שמירה" }).click();
  await expect(page.locator(".user-card", { hasText: name })).toContainText("מושבת");
  await user.reload();
  await expect(user.getByRole("heading", { name: "כניסה" })).toBeVisible();
});

test("הרשמה עצמית: המתנה, אישור אדמין וכניסה", async ({ page, browser, baseURL }, info) => {
  const key = `self-${info.project.name}`;
  const name = `נרשם ${info.project.name}`;
  await page.goto("/login");
  await page.getByRole("link", { name: "הרשמה לעובדים חדשים" }).click();
  await page.getByRole("button", { name: "שליחת ההרשמה" }).click();
  await expect(page.getByLabel("שם מלא")).toBeFocused();
  await page.getByLabel("שם מלא").fill(name);
  await page.getByLabel("שם משתמש").fill(key);
  await page.getByLabel("מחלקה").selectOption({ label: "שטח" });
  await page.getByLabel("סיסמה", { exact: true }).fill("my-own-password-1");
  await page.getByLabel("הסיסמה שוב").fill("my-own-password-1");
  // העין חושפת רק את השדה שלה, ואינה שולחת את הטופס
  const field = page.getByLabel("סיסמה", { exact: true });
  await expect(field).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "הצגת הסיסמה" }).first().click();
  await expect(field).toHaveAttribute("type", "text");
  await expect(field).toHaveValue("my-own-password-1");
  await expect(page.getByLabel("הסיסמה שוב")).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "הסתרת הסיסמה" }).click();
  await expect(field).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "שליחת ההרשמה" }).click();
  await expect(page.getByRole("heading", { name: "ההרשמה נשלחה" })).toBeVisible();
  await page.getByRole("link", { name: "למסך הכניסה" }).click();
  await signIn(page, key, "my-own-password-1");
  await expect(page.getByText("עוד ממתינה לאישור")).toBeVisible();

  const admin = await (await browser.newContext({ ...info.project.use, baseURL })).newPage();
  await admin.goto("/login");
  await expect(admin.getByText("כניסת מנהל")).toHaveCount(0);
  await signIn(admin, "admin");
  await admin.getByRole("link", { name: /^מערכת/ }).click();
  await expect(admin.getByRole("heading", { name: "לוח שנה" })).toBeVisible();
  await admin.getByRole("link", { name: /^משתמשים/ }).click();
  await admin.getByRole("button", { name: `אישור הרשמה: ${name}` }).click();
  await expectNoSideScroll(admin);
  await admin.getByRole("dialog").getByRole("button", { name: "אישור", exact: true }).click();
  await expect(admin.getByText("ההרשמה אושרה")).toBeVisible();

  await page.getByRole("button", { name: "כניסה" }).click();
  await expect(page.getByRole("heading", { name: `שלום, ${name}` })).toBeVisible();

  // מחיקה: אישור מפורש, וניתוק מיידי של המשתמש
  await admin.getByRole("button", { name: `עריכה: ${name}` }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "מחיקת המשתמש" }).click();
  await expect(admin.getByRole("dialog", { name: `למחוק את ${name}?` })).toBeVisible();
  await expectNoSideScroll(admin);
  expect((await new AxeBuilder({ page: admin }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await admin.getByRole("dialog").getByRole("button", { name: "מחיקת המשתמש" }).click();
  await expect(admin.getByText("המשתמש נמחק")).toBeVisible();
  await expect(admin.getByRole("button", { name: `עריכה: ${name}` })).toHaveCount(0);
  await page.goto("/");
  await signIn(page, key, "my-own-password-1");
  await expect(page.getByRole("alert")).toBeVisible();
});

test("לוח שנה: סטטוס לכל יום, מעבר חודש, וחסימה למי שאינו אדמין", async ({ page }) => {
  await page.goto("/admin/calendar");
  await signIn(page, "admin");
  const today = page.locator('[aria-current="date"]');
  await expect(today).toHaveAttribute("aria-pressed", "true");
  await expect(today).toHaveAccessibleName(/אושרו.*ממתינות/);
  const yossi = page.locator(".day-entry", { hasText: "יוסי מזרחי" });
  await expect(yossi).toContainText("חופשה");
  await expect(yossi).toContainText("אושר");
  await expect(page.locator(".day-entry", { hasText: "ראנה חדאד" })).toContainText("ממתין לאישור");
  await page.getByText("בלי בקשה ביום הזה").click();
  await expect(page.locator(".day-rest")).toContainText("גיל מזרחי");
  await page.getByLabel("מחלקה").selectOption({ label: "שטח" });
  await expect(yossi).toHaveCount(0);

  await page.getByRole("button", { name: "החודש הבא" }).click();
  await expect(page.locator(".calendar-day").first()).toHaveAttribute("aria-pressed", "true");
  await expect(today).toHaveCount(0);
  await page.getByRole("button", { name: "היום" }).click();
  await expect(today).toHaveAttribute("aria-pressed", "true");

  await signOut(page);
  await page.goto("/admin/calendar");
  await signIn(page, "noa");
  await expect(page.getByRole("heading", { name: "אין הרשאה" })).toBeVisible();
});

test("כל המסכים: RTL, ללא גלילה אופקית ב-320px, נגישות וניווט ישיר", async ({ page }) => {
  test.setTimeout(90_000);
  const check = async (path: string, heading: string | RegExp) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.locator(".spinner")).toHaveCount(0);
    await expectNoSideScroll(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${path}: ${v.id} ${v.nodes[0]?.html}`)).toEqual([]);
  };
  await page.setViewportSize({ width: 320, height: 568 });
  await check("/login", "כניסה");
  await check("/login/admin", "כניסה");
  await check("/register", "הרשמה");
  await page.goto("/login");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "he");
  await signIn(page, "noa");
  await expect(page.getByRole("heading", { name: "שלום, נועה ישראלי" })).toBeVisible();
  await check("/", /^שלום/);
  await check("/requests", "הבקשות שלי");
  await check("/requests/new", "בקשה חדשה");
  await check("/manage", "אין הרשאה");
  await check("/admin/users", "אין הרשאה");
  await signOut(page);

  // מפקחת: רואה הכול, בלי אף כפתור שמשנה
  await signIn(page, "maya");
  await expect(page.getByRole("heading", { name: "שלום, מאיה פרץ" })).toBeVisible();
  await check("/manage", "בקשות הצוות");
  await page.locator(".request-card", { hasText: "נועה ישראלי" }).first().click();
  await expect(page.getByRole("heading", { name: "היסטוריה" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(אישור|דחייה)$/ })).toHaveCount(0);
  await check("/manage/requests", "היסטוריית בקשות");
  await check("/admin/calendar", "לוח שנה");
  await check("/admin/users", "משתמשים");
  await expect(page.getByText("יוסי מזרחי")).toBeVisible();
  await expect(page.getByRole("button", { name: /עריכה|לאישור|משתמש חדש/ })).toHaveCount(0);
  await check("/admin/departments", "מחלקות");
  await expect(page.getByRole("button", { name: /עריכה|מחלקה חדשה/ })).toHaveCount(0);
  await signOut(page);
  await signIn(page, "dana");
  await expect(page.getByRole("heading", { name: "ניהול בקשות" })).toBeVisible();

  // למנהל מערכת אין מסכי הגשה
  await check("/", "ניהול בקשות");
  await check("/requests/new", "ניהול בקשות");
  await check("/requests", "היסטוריית בקשות");
  await expect(page.getByRole("link", { name: /בקשה חדשה|הבקשות שלי/ })).toHaveCount(0);
  await check("/manage", "ניהול בקשות");
  await page.goto("/");
  await page.getByRole("navigation", { name: "ניווט ראשי" }).getByRole("link", { name: "היסטוריה" }).click();
  await expect(page.locator(".summary-counts")).toBeVisible();
  await expect(page.locator(".request-card").first()).toBeVisible();
  await check("/manage/requests?status=approved", "היסטוריית בקשות");
  await check("/manage/members", "אנשי הצוות");
  await page.getByRole("link", { name: /נועה ישראלי/ }).click();
  await expect(page.getByRole("heading", { name: "היסטוריית בקשות: נועה ישראלי" })).toBeVisible();
  await expect(page.locator(".request-card").first()).toBeVisible();
  await check(new URL(page.url()).pathname, /^היסטוריית בקשות/);
  await check("/account", "החשבון שלי");
  await check("/account/password", "החלפת סיסמה");
  await check("/install", "הוספה למסך הבית");
  await check("/no-such-page", "הדף לא נמצא");
  await page.goto("/manage/requests");
  await page.locator(".request-card").first().click();
  await expect(page.getByRole("heading", { name: "היסטוריה" })).toBeVisible();
  await expectNoSideScroll(page);

  await signOut(page);
  await signIn(page, "admin");
  await expect(page.getByRole("heading", { name: "ניהול בקשות" })).toBeVisible();
  await check("/admin/calendar", "לוח שנה");
  await check("/admin/users", "משתמשים");
  await check("/admin/departments", "מחלקות");
  await check("/manage", "ניהול בקשות");
  await expect(page.locator(".request-card", { hasText: "גיל מזרחי" }).first()).toBeVisible();

  await page.getByRole("button", { name: "מעבר למצב כהה" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  for (const [path, heading] of [
    ["/account", "החשבון שלי"], ["/manage/requests", "היסטוריית בקשות"], ["/manage", "ניהול בקשות"], ["/manage/members", "אנשי הצוות"],
    ["/admin/calendar", "לוח שנה"], ["/admin/users", "משתמשים"], ["/install", "הוספה למסך הבית"],
  ] as const) await check(path, heading);
  await page.goto("/account");
  await page.getByRole("radio", { name: "בהיר" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.goto("/admin/departments");
  await page.getByRole("button", { name: "עריכה: תמיכה" }).click();
  await expect(page.getByRole("dialog").getByLabel("שם המחלקה")).toHaveValue("תמיכה");
  await expectNoSideScroll(page);
});

test("התקנה וכותרות: manifest, אייקונים, headers ואין service worker בלי התראות", async ({ page, request }) => {
  const document = await request.get("/some/deep/link", { headers: { "sec-fetch-mode": "navigate" } });
  expect(document.status()).toBe(200);
  expect(document.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  const api = await request.get("/api/nope", { headers: { "sec-fetch-mode": "navigate" } });
  expect(api.headers()["content-type"]).toContain("application/json");
  expect(api.headers()["cache-control"]).toBe("no-store");

  const manifest = (await (await request.get("/manifest.webmanifest")).json()) as { display: string; icons: { src: string }[] };
  expect(manifest.display).toBe("standalone");
  for (const src of [...manifest.icons.map((i) => i.src), "/apple-touch-icon.png"]) {
    expect((await request.get(src)).headers()["content-type"], src).toBe("image/png");
  }
  await page.goto("/login");
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});
