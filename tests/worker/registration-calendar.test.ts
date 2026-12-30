import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import type { AdminCalendar } from "../../src/shared/api-types";
import { addMonths } from "../../src/shared/dates";
import { usernameToEmail } from "../../src/shared/username";
import { awayFromMinuteEnd, auditActions, Client, inDays, login, makeDepartment, makeUser, PASSWORD, submit, today } from "./helpers";

let admin: Client;
let dep: string;
let other: string;

beforeAll(async () => {
  [dep, other] = [await makeDepartment("צוות"), await makeDepartment("אחר")];
  admin = await login(await makeUser("אדמין", "admin"));
});

const form = (overrides: object = {}) => ({
  name: "נרשמת חדשה",
  username: `u-${crypto.randomUUID().slice(0, 20)}`,
  password: PASSWORD,
  departmentId: dep,
  ...overrides,
});
const register = (body: object) => new Client().call("POST", "/auth/register", body);
const idOf = async (username: string) =>
  (await env.DB.prepare("select id from user where email = ?").bind(usernameToEmail(username)).first<string>("id"))!;

describe("הרשמה עצמית", () => {
  it("נרשם חסום עד לאישור, ואחריו נכנס עם הסיסמה שבחר", async () => {
    const body = form();
    const result = await register(body);
    expect(result).toMatchObject({ status: 201, body: { ok: true } });
    expect(result.headers.getSetCookie()).toEqual([]);

    expect((await new Client().signIn(body.username)).body.error.code).toBe("AWAITING_APPROVAL");
    // בלי הסיסמה הנכונה אי אפשר לדעת שההרשמה קיימת
    expect((await new Client().signIn(body.username, "wrong-password")).body.error.code).toBe("INVALID_EMAIL_OR_PASSWORD");

    expect((await admin.call("GET", "/me")).body.pendingRegistrations).toBeGreaterThanOrEqual(1);
    const [first] = (await admin.call("GET", "/admin/users")).body.items;
    expect(first).toMatchObject({ awaitingApproval: true, active: false, role: "employee" });

    const id = await idOf(body.username);
    const approve = { name: body.name, username: body.username, role: "employee", departmentId: dep, active: true };
    expect((await admin.call("PUT", `/admin/users/${id}`, approve)).body).toMatchObject({
      awaitingApproval: false, active: true, mustChangePassword: false, department: { id: dep },
    });
    const client = await login({ email: body.username });
    expect((await client.call("GET", "/me")).body).toMatchObject({ role: "employee", pendingRegistrations: 0 });
    await submit(client);
    expect(await auditActions(id)).toEqual(["registration_approved"]);

    // השבתה מאוחרת אינה הופכת אותו שוב לממתין
    await admin.call("PUT", `/admin/users/${id}`, { ...approve, active: false });
    expect((await new Client().signIn(body.username)).body.error.code).toBe("BANNED_USER");
    expect((await admin.call("POST", `/admin/users/${id}/reject-registration`)).status).toBe(409);
  });

  it("אי אפשר לבקש תפקיד או לעקוף את האישור דרך גוף הבקשה", async () => {
    const body = form({ role: "admin", banned: false, banReason: null, data: { role: "admin" } });
    expect((await register(body)).status).toBe(201);
    const row = await env.DB.prepare("select role, banned, ban_reason from user where email = ?").bind(usernameToEmail(body.username)).first();
    expect(row).toEqual({ role: "employee", banned: 1, ban_reason: "awaiting_approval" });
  });

  it("דחייה מוחקת את הפרטים, משאירה audit ומאפשרת הרשמה חדשה", async () => {
    const body = form();
    await register(body);
    const id = await idOf(body.username);
    expect((await admin.call("POST", `/admin/users/${id}/reject-registration`)).status).toBe(200);
    for (const [table, column] of [["user", "id"], ["account", "user_id"], ["department_member", "user_id"]]) {
      expect(await env.DB.prepare(`select count(*) n from ${table} where ${column} = ?`).bind(id).first("n")).toBe(0);
    }
    expect(await auditActions(id)).toEqual(["registration_rejected"]);
    expect((await register(body)).status).toBe(201);
  });

  it("דחיית הרשמה אינה יכולה למחוק משתמש פעיל", async () => {
    const user = await makeUser("פעיל", "employee", { memberOf: dep });
    expect((await admin.call("POST", `/admin/users/${user.id}/reject-registration`)).status).toBe(409);
    expect(await idOf(user.email)).toBe(user.id);
  });

  it("רק מנהל מערכת מאשר, דוחה ורואה את ההמתנה", async () => {
    const body = form();
    await register(body);
    const id = await idOf(body.username);
    const employee = await login(await makeUser("עובדת", "employee", { memberOf: dep }));
    const approve = { name: body.name, username: body.username, role: "employee", departmentId: dep, active: true };
    expect((await employee.call("PUT", `/admin/users/${id}`, approve)).status).toBe(403);
    expect((await employee.call("POST", `/admin/users/${id}/reject-registration`)).status).toBe(403);
    expect((await admin.call("DELETE", `/admin/users/${id}`)).body.error.code).toBe("AWAITING_APPROVAL");
    expect((await employee.call("GET", "/me")).body.pendingRegistrations).toBe(0);
    const members = (await admin.call("GET", "/manager/members")).body.items;
    expect(members.some((m: { id: string }) => m.id === id)).toBe(false);
  });

  it("קלט לא תקין, שם תפוס והרשמות מקבילות", async () => {
    const existing = await makeUser("קיים", "employee", { memberOf: dep });
    const field = async (o: object) => Object.keys((await register(form(o))).body.error.fields);
    expect(await field({ username: existing.email })).toEqual(["username"]);
    expect(await field({ username: "רווח כאן" })).toEqual(["username"]);
    expect(await field({ password: "abc" })).toEqual(["password"]);
    expect((await register(form({ password: "1234" }))).status).toBe(201);
    expect(await field({ departmentId: null })).toEqual(["departmentId"]);
    expect(await field({ departmentId: "nope" })).toEqual(["departmentId"]);
    const body = form();
    const statuses = (await Promise.all([register(body), register(body)])).map((r) => r.status).sort();
    expect(statuses).toEqual([201, 400]);
  });

  it("הגבלת קצב לפי IP", { timeout: 20_000 }, async () => {
    await awayFromMinuteEnd();
    const client = new Client();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await client.call("POST", "/auth/register", form({ departmentId: "x" }))).status);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("לוח שנה למנהל מערכת", () => {
  const calendar = (query: string, client = admin) => client.call<AdminCalendar>("GET", `/admin/calendar${query}`);

  it("מציג סטטוסים פעילים בלבד, בלי סיבה, ומסנן לפי מחלקה", async () => {
    const boss = await login(await makeUser("מנהלת", "admin"));
    const user = await makeUser("עובדת", "employee", { memberOf: dep });
    const client = await login(user);
    const at = (n: number) => ({ startDate: inDays(n), endDate: inDays(n) });
    const decide = (r: { id: string; version: number }, decision: string) =>
      boss.call("POST", `/requests/${r.id}/decision`, { decision, note: "כי", version: r.version });
    const approved = await submit(client, at(3));
    const pending = await submit(client, at(4));
    const rejected = await submit(client, at(5));
    const cancelled = await submit(client, at(6));
    expect((await decide(approved, "approved")).status).toBe(200);
    expect((await decide(rejected, "rejected")).status).toBe(200);
    expect((await client.call("POST", `/requests/${cancelled.id}/cancel`, { version: 1 })).status).toBe(200);

    const seen = new Map<string, AdminCalendar["entries"][number]>();
    for (const month of new Set([3, 4, 5, 6].map((n) => inDays(n).slice(0, 7)))) {
      const { status, body } = await calendar(`?month=${month}&departmentId=${dep}`);
      expect(status).toBe(200);
      expect(body.members).toContainEqual({ id: user.id, name: user.name });
      for (const e of body.entries) if (e.requester.id === user.id) seen.set(e.id, e);
    }
    expect([...seen.keys()].sort()).toEqual([approved.id, pending.id].sort());
    expect(seen.get(approved.id)).toMatchObject({ status: "approved", type: "vacation" });
    expect(JSON.stringify([...seen.values()])).not.toContain("טיול משפחתי");

    const elsewhere = await calendar(`?month=${inDays(3).slice(0, 7)}&departmentId=${other}`);
    expect(elsewhere.body.entries).toEqual([]);
    expect(elsewhere.body.members).toEqual([]);
  });

  it("בקשה שחוצה חודשים מופיעה בכל אחד מהם", async () => {
    const client = await login(await makeUser("עובד", "employee", { memberOf: dep }));
    const start = addMonths(today.slice(0, 7), 2);
    const r = await submit(client, { startDate: `${start}-20`, endDate: `${addMonths(start, 2)}-05` });
    const has = async (n: number) =>
      (await calendar(`?month=${addMonths(start, n)}`)).body.entries.some((e) => e.id === r.id);
    expect([await has(-1), await has(0), await has(1), await has(2), await has(3)]).toEqual([false, true, true, true, false]);
  });

  it("חסום לעובדים, וחודש לא תקין נדחה", async () => {
    expect((await calendar("", await login(await makeUser("ע", "employee", { memberOf: dep })))).status).toBe(403);
    expect((await calendar("", new Client())).status).toBe(401);
    expect((await calendar("?month=2026-13")).status).toBe(400);
    expect((await calendar("")).body.month).toBe(today.slice(0, 7));
  });
});

describe("היסטוריית בקשות", () => {
  it("סיכום שנתי: ימים רק בתוך השנה, והפרדה בין משתמשים", async () => {
    const user = await makeUser("היסטוריה", "employee", { memberOf: dep });
    const [client, boss, stranger] = await Promise.all([
      login(user),
      makeUser("מנהלת", "admin").then(login),
      makeUser("עמית", "employee", { memberOf: dep }).then(login),
    ]);
    // ישירות למסד, כי אי אפשר להגיש כל כך רחוק אחורה
    const insert = (type: string, start: string, end: string, status: string, from: string | null = null, userId = user.id, departmentId = dep) =>
      env.DB.prepare(
        `insert into request (id, user_id, department_id, type, start_date, end_date, from_time, reason, status, client_key,
          decided_by, decided_at, created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'x', ?8, ?1, ?9, ?10, 1, 1)`,
      ).bind(crypto.randomUUID(), userId, departmentId, type, start, end, from, status,
        ...(status === "approved" ? [adminId, 1] : [null, null])).run();
    const adminId = (await admin.call("GET", "/me")).body.id as string;
    await insert("vacation", "2020-12-30", "2021-01-02", "approved");
    await insert("vacation", "2021-05-01", "2021-05-01", "approved");
    await insert("late", "2021-06-01", "2021-06-01", "approved", "10:00");
    await insert("sick", "2021-07-01", "2021-07-02", "cancelled");

    const expected = [
      { type: "late", status: "approved", count: 1, days: 0 },
      { type: "sick", status: "cancelled", count: 1, days: 2 },
      { type: "vacation", status: "approved", count: 2, days: 3 },
    ];
    expect((await client.call("GET", "/requests/summary?year=2021")).body).toEqual({ year: 2021, rows: expected });
    for (const viewer of [boss, admin]) {
      expect((await viewer.call("GET", `/manager/members/${user.id}/summary?year=2021`)).body.rows).toEqual(expected);
      expect((await viewer.call("GET", `/manager/members/${user.id}`)).body).toEqual({
        id: user.id, name: user.name, active: true, department: { id: dep, name: expect.any(String) },
      });
    }
    expect((await stranger.call("GET", `/manager/members/${user.id}`)).status).toBe(403);
    expect((await stranger.call("GET", `/manager/members/${user.id}/summary?year=2021`)).status).toBe(403);
    expect((await client.call("GET", `/manager/members/${user.id}`)).status).toBe(403);
    expect((await client.call("GET", "/requests/summary?year=abc")).status).toBe(400);

    // הסיכום הכולל מאחד עובדים, ופתוח למנהל מערכת בלבד
    const second = await makeUser("נוסף", "employee", { memberOf: other });
    await insert("sick", "2021-08-01", "2021-08-01", "cancelled", null, second.id, other);
    expect((await admin.call("GET", "/manager/summary?year=2021")).body.rows).toEqual([
      expected[0], { type: "sick", status: "cancelled", count: 2, days: 3 }, expected[2],
    ]);
    expect((await client.call("GET", "/manager/summary?year=2021")).status).toBe(403);
  });
});
