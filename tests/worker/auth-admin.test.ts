import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { getPasswordHasher } from "../../src/worker/password-hasher";
import { awayFromMinuteEnd, auditActions, Client, inDays, login, makeDepartment, makeUser, ORIGIN, PASSWORD, submit, today } from "./helpers";

let admin: Client;
let adminUser: { id: string; email: string };
let dep: string;

beforeAll(async () => {
  dep = await makeDepartment("צוות");
  adminUser = await makeUser("אדמין", "admin");
  admin = await login(adminUser);
});

describe("כניסה ו-session", () => {
  it("cookie מאובטח, וה-token אינו נחשף בתשובה", async () => {
    const user = await makeUser("א", "employee", { memberOf: dep });
    const result = await new Client().signIn(user.email);
    expect(result.body).toEqual({ ok: true });
    const cookie = result.headers.getSetCookie().find((c) => c.includes("session_token"))!;
    expect(cookie).toMatch(/^__Secure-/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(result.headers.get("cache-control")).toBe("no-store");
  });

  it("סיסמה שגויה ומשתמש לא קיים מחזירים אותה תשובה", async () => {
    const user = await makeUser("א", "employee");
    const [wrong, missing] = await Promise.all([
      new Client().signIn(user.email, "wrong-password"),
      new Client().signIn("nobody@example.test", "wrong-password"),
    ]);
    expect(wrong.status).toBe(401);
    expect(missing).toMatchObject({ status: 401, body: wrong.body });
  });

  it("הגבלת ניסיונות לפי IP, גם כשמתחלפים חשבונות", { timeout: 20_000 }, async () => {
    await awayFromMinuteEnd();
    const attacker = new Client();
    const statuses: number[] = [];
    for (let i = 0; i < 22; i++) statuses.push((await attacker.signIn(`ip${i}@example.test`, "guess")).status);
    expect(statuses.slice(0, 20).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(20)).toEqual([429, 429]);
  });

  it("הגבלת ניסיונות לפי חשבון, גם כשמתחלפות כתובות IP", { timeout: 20_000 }, async () => {
    await awayFromMinuteEnd();
    const user = await makeUser("יעד", "employee");
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await new Client().signIn(user.email, "guess")).status);
    expect(statuses.at(-1)).toBe(429);
  });

  it("יציאה מבטלת את ה-session בשרת", async () => {
    const client = await login(await makeUser("א", "employee", { memberOf: dep }));
    const stolen = new Client();
    stolen.cookie = client.cookie;
    expect((await client.call("POST", "/auth/sign-out")).status).toBe(200);
    expect((await stolen.call("GET", "/me")).status).toBe(401);
  });

  it("CSRF: origin זר, origin חסר ותוכן שאינו JSON נחסמים", async () => {
    const client = await login(await makeUser("א", "employee", { memberOf: dep }));
    expect((await client.call("POST", "/auth/sign-out", {}, { origin: "https://evil.test" })).status).toBe(403);
    expect((await client.call("POST", "/auth/sign-out", {}, { origin: "" })).status).toBe(403);
    expect((await client.call("POST", "/requests", {}, { "content-type": "text/plain" })).status).toBe(415);
    expect((await client.call("POST", "/requests", {}, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await client.call("GET", "/me")).status).toBe(200);
  });

  it("נתיבי Better Auth המובנים, כולל ההרשמה שלו, אינם נגישים", async () => {
    const signUp = { email: "new@example.test", password: PASSWORD, name: "x" };
    expect([401, 404]).toContain((await new Client().call("POST", "/auth/sign-up/email", signUp)).status);
    for (const path of ["/auth/admin/create-user", "/auth/admin/set-role", "/auth/admin/impersonate-user", "/auth/update-user"]) {
      expect((await admin.call("POST", path, { userId: adminUser.id, role: "admin" })).status, path).toBe(404);
    }
    const count = await env.DB.prepare("select count(*) n from user where email = 'new@example.test'").first("n");
    expect(count).toBe(0);
  });
});

describe("סיסמאות", () => {
  it("משתמש חדש: סיסמה ראשונית אקראית, וחובת החלפה לפני כל פעולה", async () => {
    const created = await admin.call("POST", "/admin/users", {
      name: "חדשה", username: "New.User", role: "employee", departmentId: dep,
    });
    expect(created.status).toBe(201);
    expect(created.body.user).toMatchObject({ username: "new.user", active: true, mustChangePassword: true });
    const temp = created.body.temporaryPassword as string;
    expect(temp).toMatch(/^(\w{4}-){3}\w{4}$/);

    const client = new Client();
    expect((await client.signIn("New.User", temp)).status).toBe(200);
    expect((await client.call("GET", "/me")).body.mustChangePassword).toBe(true);
    expect((await client.call("GET", "/requests")).body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");

    const change = (currentPassword: string, newPassword: string) =>
      client.call("POST", "/auth/change-password", { currentPassword, newPassword });
    expect((await change(temp, temp)).body.error.code).toBe("PASSWORD_UNCHANGED");
    expect((await change(temp, "short")).body.error.code).toBe("PASSWORD_TOO_SHORT");
    expect((await change("wrong-current", "A-long-new-password")).body.error.code).toBe("INVALID_PASSWORD");
    expect((await client.call("GET", "/me")).body.mustChangePassword).toBe(true);

    expect((await change(temp, "A-long-new-password")).status).toBe(200);
    expect((await client.call("GET", "/me")).body.mustChangePassword).toBe(false);
    expect((await client.call("GET", "/requests")).status).toBe(200);
    expect((await new Client().signIn("New.User", temp)).status).toBe(401);
    expect(await auditActions(created.body.user.id)).toEqual(["created", "password_changed"]);
  });

  it("איפוס על ידי אדמין מבטל sessions קיימים ומחייב החלפה", async () => {
    const user = await makeUser("א", "employee", { memberOf: dep });
    const client = await login(user);
    const reset = await admin.call("POST", `/admin/users/${user.id}/reset-password`);
    expect(reset.status).toBe(200);
    expect((await client.call("GET", "/me")).status).toBe(401);
    expect((await new Client().signIn(user.email, PASSWORD)).status).toBe(401);
    const fresh = new Client();
    expect((await fresh.signIn(user.email, reset.body.temporaryPassword)).status).toBe(200);
    expect((await fresh.call("GET", "/me")).body.mustChangePassword).toBe(true);
  });

  it("הגיבוב הוא scrypt של Better Auth עם הפרמטרים המקוריים", async () => {
    const hasher = getPasswordHasher(env);
    const hash = await hasher.hash(PASSWORD);
    const { scryptSync } = await import("node:crypto");
    const [salt, key] = hash.split(":") as [string, string];
    const expected = scryptSync(PASSWORD, salt, 64, { N: 16384, r: 16, p: 1, maxmem: 2 ** 27 });
    expect(key).toBe(expected.toString("hex"));
    expect(await hasher.verify(hash, "other")).toBe(false);
  });
});

describe("ניהול משתמשים ומחלקות", () => {
  const update = async (id: string, body: object) => {
    const username = await env.DB.prepare("select email from user where id = ?").bind(id).first<string>("email");
    return admin.call("PUT", `/admin/users/${id}`, { username, ...body });
  };

  it("השבתה חוסמת מיד session קיים וכניסה חדשה", async () => {
    const user = await makeUser("מושבת", "employee", { memberOf: dep });
    const client = await login(user);
    expect((await client.call("GET", "/me")).status).toBe(200);
    expect((await update(user.id, { name: user.name, role: "employee", departmentId: dep, active: false })).status).toBe(200);
    expect((await client.call("GET", "/me")).status).toBe(401);
    expect((await new Client().signIn(user.email)).body.error.code).toBe("BANNED_USER");
  });

  it("גם session ששרד במסד נחסם כשהמשתמש מושבת", async () => {
    const user = await makeUser("מושבת", "employee", { memberOf: dep });
    const client = await login(user);
    await env.DB.prepare("update user set banned = 1 where id = ?").bind(user.id).run();
    expect((await client.call("GET", "/requests")).status).toBe(401);
  });

  it("הורדת תפקיד הניהול תקפה מיד", async () => {
    const user = await makeUser("מנהל", "admin", { memberOf: dep });
    const client = await login(user);
    expect((await client.call("GET", "/manager/dashboard")).status).toBe(200);
    await update(user.id, { name: user.name, role: "employee", departmentId: dep, active: true });
    expect((await client.call("GET", "/manager/dashboard")).status).toBe(403);
    expect((await client.call("GET", "/me")).body.role).toBe("employee");
  });

  it("מעבר מחלקה מעביר בקשות ממתינות בלבד, עם audit", async () => {
    const target = await makeDepartment("יעד");
    const user = await makeUser("עובר", "employee", { memberOf: dep });
    const client = await login(user);
    const r = await submit(client);
    expect(r.department.id).toBe(dep);
    await update(user.id, { name: user.name, role: "employee", departmentId: target, active: true });
    expect((await admin.call("GET", `/requests/${r.id}`)).body).toMatchObject({ department: { id: target }, version: 2 });
    expect(await auditActions(r.id)).toEqual(["created", "transferred"]);
  });

  it("חשבון ותיק עם מייל נכנס כרגיל, ואדמין יכול לתת לו שם משתמש", async () => {
    const user = await makeUser("ותיק", "employee", { memberOf: dep });
    const other = await makeUser("אחר", "employee", { memberOf: dep });
    const client = await login(user);
    expect((await client.call("GET", "/me")).body.username).toBe(user.email);
    const body = { name: user.name, role: "employee", departmentId: dep, active: true };
    expect((await update(user.id, { ...body, username: "Vatik.1" })).body.username).toBe("vatik.1");
    expect((await client.call("GET", "/me")).body.username).toBe("vatik.1");
    expect((await new Client().signIn("VATIK.1")).status).toBe(200);
    expect((await new Client().signIn(user.email)).status).toBe(401);
    expect((await update(other.id, { ...body, username: "vatik.1" })).body.error.fields.username).toBeTruthy();
    expect((await update(other.id, { ...body, username: "x@y.zz" })).body.error.fields.username).toBeTruthy();
  });

  it("מחיקת משתמש: ניתוק מיידי, שם פנוי, והיסטוריה נשמרת", async () => {
    const user = await makeUser("נמחקת", "employee", { memberOf: dep });
    const client = await login(user);
    const done = await submit(client, { startDate: today, endDate: today });
    const pending = await submit(client, { startDate: inDays(20), endDate: inDays(20) });
    await admin.call("POST", `/requests/${done.id}/decision`, { decision: "approved", version: 1 });
    const todayTotal = async () =>
      (await admin.call("GET", "/manager/dashboard")).body.todayCounts.reduce((n: number, c: any) => n + c.count, 0);
    const before = await todayTotal();

    const coworker = await login(await makeUser("עמיתה", "employee", { memberOf: dep }));
    expect((await coworker.call("DELETE", `/admin/users/${user.id}`)).status).toBe(403);
    expect((await admin.call("DELETE", `/admin/users/${adminUser.id}`)).body.error.code).toBe("SELF_DELETE");
    expect((await admin.call("DELETE", `/admin/users/${user.id}`)).status).toBe(200);

    expect((await client.call("GET", "/me")).status).toBe(401);
    expect((await new Client().signIn(user.email)).status).toBe(401);
    for (const table of ["session", "account", "department_member"]) {
      expect(await env.DB.prepare(`select count(*) n from ${table} where user_id = ?`).bind(user.id).first("n"), table).toBe(0);
    }
    const found = await admin.call("GET", `/admin/users?q=${encodeURIComponent("נמחקת")}`);
    expect(found.body.items).toEqual([]);

    // בהיסטוריה: מה שהוכרע נשאר, מה שהמתין בוטל. בתמונת המצב היומית: כלום.
    const history = (await admin.call("GET", `/manager/requests?userId=${user.id}`)).body.items;
    expect(history.map((r: any) => [r.id, r.status])).toEqual(
      expect.arrayContaining([[done.id, "approved"], [pending.id, "cancelled"]]),
    );
    expect(await auditActions(pending.id)).toEqual(["created", "cancelled"]);
    expect(await auditActions(user.id)).toEqual(["deleted"]);
    expect(await todayTotal()).toBe(before - 1);
    const { entries } = (await admin.call("GET", "/admin/calendar")).body;
    expect(entries.some((e: any) => e.requester.id === user.id)).toBe(false);

    // אי אפשר להחזיר לחיים, ושם המשתמש פנוי
    const body = { name: "נמחקת", role: "employee", departmentId: dep, active: true };
    expect((await update(user.id, { ...body, username: "revive" })).status).toBe(404);
    expect((await admin.call("POST", `/admin/users/${user.id}/reset-password`)).status).toBe(404);
    expect((await admin.call("DELETE", `/admin/users/${user.id}`)).status).toBe(404);
    expect((await env.DB.prepare("select count(*) n from user where email = ?").bind(user.email).first("n"))).toBe(0);
  });

  it("שני מנהלים שמוחקים זה את זה במקביל: אחד נשאר", async () => {
    const [a, b] = await Promise.all([makeUser("א", "admin"), makeUser("ב", "admin")]);
    const [ca, cb] = await Promise.all([login(a), login(b)]);
    await Promise.all([ca.call("DELETE", `/admin/users/${b.id}`), cb.call("DELETE", `/admin/users/${a.id}`)]);
    const n = await env.DB.prepare("select count(*) n from user where role = 'admin' and banned = 0 and id in (?, ?)").bind(a.id, b.id).first("n");
    expect(n).toBe(1);
  });

  it("אי אפשר להינעל בחוץ", async () => {
    const self = { name: "אדמין", role: "employee", departmentId: dep, active: true };
    expect((await update(adminUser.id, self)).body.error.code).toBe("SELF_LOCKOUT");
    // שני אדמינים שמסירים זה את זה במקביל
    const second = await makeUser("אדמין ב", "admin");
    const other = await login(second);
    await env.DB.prepare("update user set role = 'employee' where role = 'admin' and id not in (?, ?)").bind(adminUser.id, second.id).run();
    await Promise.all([
      update(second.id, { ...self, name: "ב" }),
      other.call("PUT", `/admin/users/${adminUser.id}`, { ...self, username: adminUser.email }),
    ]);
    const n = await env.DB.prepare("select count(*) n from user where role='admin' and banned=0").first<number>("n");
    expect(n).toBe(1);
    await env.DB.prepare("update user set role='admin', banned=0 where id=?").bind(adminUser.id).run();
  });

  it("מחלקה: יצירה, שם כפול, שינוי שם והשבתה", async () => {
    const created = await admin.call("POST", "/admin/departments", { name: "מחלקה חדשה" });
    expect(created.status).toBe(201);
    expect((await admin.call("POST", "/admin/departments", { name: "מחלקה חדשה" })).status).toBe(400);
    await makeUser("עובד", "employee", { memberOf: created.body.id });
    const put = (name: string, active = true) =>
      admin.call("PUT", `/admin/departments/${created.body.id}`, { name, active });
    expect((await put("שם מעודכן")).status).toBe(200);
    expect((await put("שם מעודכן", false)).body.error.code).toBe("DEPARTMENT_NOT_EMPTY");
    const list = await admin.call("GET", "/admin/departments");
    expect(list.body.items.find((d: any) => d.id === created.body.id)).toMatchObject({
      name: "שם מעודכן", active: true, memberCount: 1,
    });
  });

  it("שם משתמש כפול או לא תקין, עובד ללא מחלקה ומחלקה שאינה קיימת נדחים", async () => {
    const user = await makeUser("קיים", "employee", { memberOf: dep });
    const create = (o: object) =>
      admin.call("POST", "/admin/users", { name: "בדיקה", username: "a.b", role: "employee", departmentId: dep, ...o });
    await create({ username: "taken-name" });
    for (const username of ["Taken-Name", "ab", "a b c", "דנה", "a..b", "x@user.invalid", user.email]) {
      expect((await create({ username })).body.error.fields.username, username).toBeTruthy();
    }
    expect((await create({ departmentId: null })).body.error.fields.departmentId).toBeTruthy();
    expect((await create({ departmentId: "nope" })).body.error.fields.departmentId).toBeTruthy();
    expect((await create({ role: "root" })).status).toBe(400);
    expect((await create({ role: "manager" })).status).toBe(400);
  });

  it("תשובות הניהול אינן כוללות שדות הזדהות", async () => {
    const list = await admin.call("GET", "/admin/users");
    expect(Object.keys(list.body.items[0]).sort()).toEqual(
      ["active", "awaitingApproval", "department", "id", "mustChangePassword", "name", "role", "username"],
    );
  });
});

it("בריאות וכתובת API שאינה קיימת מחזירות JSON", async () => {
  expect((await new Client().call("GET", "/health")).body).toEqual({ ok: true });
  expect((await admin.call("GET", "/nope")).body.error.code).toBe("NOT_FOUND");
  expect(ORIGIN).toMatch(/^https/);
});
