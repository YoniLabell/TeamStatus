import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { auditActions, Client, inDays, login, makeDepartment, makeUser, promotedWithRequest, submit, today, vacation } from "./helpers";

let depA: string, depB: string;
let employee: Client, coworker: Client, manager: Client, manager2: Client, formerManager: Client, admin: Client;
let managerId: string;
let employeeId: string;

beforeAll(async () => {
  depA = await makeDepartment("א");
  depB = await makeDepartment("ב");
  const users = await Promise.all([
    makeUser("עובדת", "employee", { memberOf: depA }),
    makeUser("עמית", "employee", { memberOf: depA }),
    makeUser("מנהלת", "admin", { memberOf: depA }),
    makeUser("מנהל שני", "admin", { memberOf: depB }),
    makeUser("מנהל לשעבר", "manager", { memberOf: depA, manages: [depA] }),
    makeUser("אדמין", "admin"),
  ]);
  employeeId = users[0].id;
  managerId = users[2].id;
  [employee, coworker, manager, manager2, formerManager, admin] = (await Promise.all(users.map(login))) as [
    Client, Client, Client, Client, Client, Client,
  ];
});

const decide = (c: Client, r: { id: string; version: number }, decision: string, note?: string) =>
  c.call("POST", `/requests/${r.id}/decision`, { decision, note, version: r.version });

describe("מחזור החיים של בקשה", () => {
  it("יצירה, עריכה ואישור נשמרים עם audit", async () => {
    const created = await submit(employee, { startDate: inDays(10), endDate: inDays(11) });
    expect(created).toMatchObject({ status: "pending", version: 1, canEdit: true, canDecide: false });

    const { clientKey: _, ...body } = vacation({ startDate: inDays(10), endDate: inDays(12), reason: "שינוי" });
    const edited = await employee.call("PUT", `/requests/${created.id}`, { ...body, version: 1 });
    expect(edited.body).toMatchObject({ endDate: inDays(12), version: 2 });

    const seen = await manager.call("GET", `/requests/${created.id}`);
    expect(seen.body.canDecide).toBe(true);
    const approved = await decide(manager, edited.body, "approved", "חופשה נעימה");
    expect(approved.status).toBe(200);

    const final = await employee.call("GET", `/requests/${created.id}`);
    expect(final.body).toMatchObject({
      status: "approved",
      canEdit: false,
      decision: { byName: "מנהלת", note: "חופשה נעימה" },
    });
    expect(final.body.decision.at).toMatch(/Z$/);
    expect(final.body.history.map((h: any) => h.action)).toEqual(["created", "edited", "approved"]);
    expect(final.body.history[1].changes).toEqual({
      endDate: { from: inDays(11), to: inDays(12) },
      reason: { from: "טיול משפחתי", to: "שינוי" },
    });
  });

  it("ביטול אפשרי רק לבקשה ממתינה, ורק למגיש", async () => {
    const r = await submit(employee, { startDate: inDays(20), endDate: inDays(20) });
    expect((await manager.call("POST", `/requests/${r.id}/cancel`, { version: 1 })).status).toBe(403);
    expect((await coworker.call("POST", `/requests/${r.id}/cancel`, { version: 1 })).status).toBe(404);
    expect((await employee.call("POST", `/requests/${r.id}/cancel`, { version: 1 })).body.status).toBe("cancelled");
    const again = await employee.call("POST", `/requests/${r.id}/cancel`, { version: 2 });
    expect(again).toMatchObject({ status: 409, body: { error: { code: "CONFLICT" } } });
    expect((await decide(manager, { id: r.id, version: 2 }, "approved")).status).toBe(409);
    expect(await auditActions(r.id)).toEqual(["created", "cancelled"]);
  });

  it("אפשר לדחות בלי הערה", async () => {
    const r = await submit(employee, { startDate: inDays(22), endDate: inDays(22) });
    expect((await decide(manager, r, "rejected", "   ")).body).toMatchObject({ status: "rejected", decision: { note: null } });
    expect(await auditActions(r.id)).toEqual(["created", "rejected"]);
  });

  it("אי אפשר לערוך אחרי החלטה", async () => {
    const r = await submit(employee, { startDate: inDays(24), endDate: inDays(24) });
    await decide(manager, r, "approved");
    const { clientKey: _, ...body } = vacation({ startDate: inDays(25), endDate: inDays(25) });
    expect((await employee.call("PUT", `/requests/${r.id}`, { ...body, version: 2 })).status).toBe(409);
  });

  it("השרת דוחה קלט לא תקין גם אם הלקוח שלח אותו", async () => {
    const bad = [
      { type: "late", startDate: today, endDate: today, toTime: null },
      { startDate: inDays(-1) },
      { startDate: "2026-02-30" },
      { type: "salary" },
      { reason: "x".repeat(301) },
    ];
    for (const o of bad) {
      expect((await employee.call("POST", "/requests", vacation(o))).status, JSON.stringify(o)).toBe(400);
    }
  });

  it("הלקוח אינו יכול לקבוע סטטוס, מגיש או מחלקה", async () => {
    const r = await submit(employee, {
      startDate: inDays(26), endDate: inDays(26), status: "approved", userId: managerId, departmentId: depB,
    });
    expect(r).toMatchObject({ status: "pending", requester: { id: employeeId }, department: { id: depA } });
  });
});

describe("הפרדת מידע", () => {
  it("עובד אינו רואה בקשה של עמית, גם באותה מחלקה", async () => {
    const r = await submit(employee, { startDate: inDays(30), endDate: inDays(30) });
    expect((await coworker.call("GET", `/requests/${r.id}`)).status).toBe(404);
    const list = await coworker.call("GET", "/requests");
    expect(list.body.items.some((i: any) => i.id === r.id)).toBe(false);
    const filtered = await coworker.call("GET", `/requests?userId=${employeeId}`);
    expect(filtered.body.items).toEqual([]);
    const { clientKey: _, ...body } = vacation({ startDate: inDays(31), endDate: inDays(31) });
    expect((await coworker.call("PUT", `/requests/${r.id}`, { ...body, version: 1 })).status).toBe(404);
  });

  it("תפקיד מנהל המחלקה שבוטל אינו מקנה שום הרשאה, גם אם נשאר במסד", async () => {
    const r = await submit(employee, { startDate: inDays(32), endDate: inDays(32) });
    expect((await formerManager.call("GET", "/me")).body.role).toBe("employee");
    expect((await formerManager.call("GET", `/requests/${r.id}`)).status).toBe(404);
    expect((await decide(formerManager, r, "approved")).status).toBe(404);
    for (const path of ["/manager/dashboard", "/manager/requests", "/manager/members", "/admin/users", "/admin/calendar"]) {
      expect((await formerManager.call("GET", path)).status, path).toBe(403);
    }
    expect(await auditActions(r.id)).toEqual(["created"]);
  });

  it("מנהל מערכת מחליט בכל המחלקות, אבל לא בבקשה של עצמו", async () => {
    const r = await submit(employee, { startDate: inDays(33), endDate: inDays(33) });
    expect((await admin.call("GET", `/requests/${r.id}`)).body.canDecide).toBe(true);
    const list = await admin.call("GET", `/manager/requests?userId=${employeeId}`);
    expect(list.body.items.some((i: any) => i.id === r.id)).toBe(true);
    expect((await admin.call("GET", "/manager/dashboard")).body.pendingTotal).toBeGreaterThan(0);
    expect((await decide(admin, r, "approved")).body).toMatchObject({ status: "approved", decision: { byName: "אדמין" } });

    // בקשה מהתקופה שבה המנהל היה עובד
    const { client: promoted, request: own } = await promotedWithRequest(depA, { startDate: inDays(33), endDate: inDays(33) });
    expect(own.canDecide).toBe(false);
    expect((await decide(promoted, own, "approved")).body.error.code).toBe("SELF_DECISION");
    expect((await decide(admin, own, "approved")).status).toBe(200);
  });

  it("מנהל מערכת אינו יכול להגיש בקשה, גם אם הוא משויך למחלקה", async () => {
    const r = await manager.call("POST", "/requests", vacation({ startDate: inDays(35), endDate: inDays(35) }));
    expect(r).toMatchObject({ status: 403, body: { error: { code: "ADMIN_CANNOT_REQUEST" } } });
    expect((await manager.call("GET", "/requests")).body.items).toEqual([]);
  });

  it("עובד חסום ממסכי הניהול ב-API", async () => {
    for (const path of ["/manager/dashboard", "/manager/requests", "/manager/members", "/admin/users", "/admin/departments"]) {
      expect((await employee.call("GET", path)).status, path).toBe(403);
    }
  });

  it("ללא התחברות אין גישה", async () => {
    for (const path of ["/me", "/requests", "/manager/dashboard", "/admin/users"]) {
      expect((await new Client().call("GET", path)).status, path).toBe(401);
    }
  });

  it("הסרת תפקיד הניהול חוסמת החלטה מיד", async () => {
    const m = await makeUser("מ", "admin");
    const mc = await login(m);
    const r = await submit(employee, { startDate: inDays(34), endDate: inDays(34) });
    await env.DB.prepare("update user set role = 'employee' where id = ?").bind(m.id).run();
    expect((await decide(mc, r, "approved")).status).toBe(404);
  });
});

describe("אישור עצמי", () => {
  it("מנהל אינו מחליט בבקשה של עצמו; מנהל אחר כן", async () => {
    const { client: promoted, request: r } = await promotedWithRequest(depA, { startDate: inDays(5), endDate: inDays(6) });
    expect(r.canDecide).toBe(false);
    const self = await decide(promoted, r, "approved");
    expect(self).toMatchObject({ status: 403, body: { error: { code: "SELF_DECISION" } } });
    const dashboard = await promoted.call("GET", "/manager/dashboard");
    expect(dashboard.body.pending.some((p: any) => p.id === r.id)).toBe(false);
    expect((await decide(manager2, r, "approved")).status).toBe(200);
  });

  it("גם המסד עצמו חוסם אישור עצמי", async () => {
    const r = await submit(employee, { startDate: inDays(8), endDate: inDays(8) });
    await expect(
      env.DB.prepare("update request set status='approved', decided_by=user_id, decided_at=1 where id=?").bind(r.id).run(),
    ).rejects.toThrow(/CHECK/);
  });
});

describe("כפילויות ותחרות", () => {
  it("אותו טופס שנשלח פעמיים במקביל יוצר בקשה אחת", async () => {
    const body = vacation({ startDate: inDays(40), endDate: inDays(41) });
    const results = await Promise.all([1, 2, 3].map(() => employee.call("POST", "/requests", body)));
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    expect(await auditActions(results[0]!.body.id)).toEqual(["created"]);
  });

  it("בקשה חופפת מאותו סוג נחסמת, מסוג אחר לא", async () => {
    const r = await submit(employee, { startDate: inDays(50), endDate: inDays(52) });
    const overlap = await employee.call("POST", "/requests", vacation({ startDate: inDays(52), endDate: inDays(53) }));
    expect(overlap).toMatchObject({ status: 409, body: { error: { code: "DUPLICATE", requestId: r.id } } });
    await submit(employee, { type: "late", startDate: inDays(52), endDate: inDays(52), toTime: "10:00" });
    await employee.call("POST", `/requests/${r.id}/cancel`, { version: 1 });
    await submit(employee, { startDate: inDays(52), endDate: inDays(53) });
  });

  it("עריכה אינה יכולה ליצור חפיפה", async () => {
    await submit(employee, { startDate: inDays(60), endDate: inDays(61) });
    const r = await submit(employee, { startDate: inDays(63), endDate: inDays(63) });
    const { clientKey: _, ...body } = vacation({ startDate: inDays(61), endDate: inDays(63) });
    expect((await employee.call("PUT", `/requests/${r.id}`, { ...body, version: 1 })).body.error.code).toBe("DUPLICATE");
    expect(await auditActions(r.id)).toEqual(["created"]);
  });

  it("שני מנהלים במקביל: החלטה אחת בלבד נקלטת ונרשמת", async () => {
    const r = await submit(employee, { startDate: inDays(70), endDate: inDays(70) });
    const [a, b] = await Promise.all([decide(manager, r, "approved"), decide(manager2, r, "rejected", "לא")]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const winner = a.status === 200 ? "approved" : "rejected";
    expect((await employee.call("GET", `/requests/${r.id}`)).body.status).toBe(winner);
    expect(await auditActions(r.id)).toEqual(["created", winner]);
  });

  it("מנהל אינו מאשר גרסה ישנה שנערכה בינתיים", async () => {
    const r = await submit(employee, { startDate: inDays(72), endDate: inDays(72) });
    const { clientKey: _, ...body } = vacation({ startDate: inDays(72), endDate: inDays(80) });
    await employee.call("PUT", `/requests/${r.id}`, { ...body, version: 1 });
    expect((await decide(manager, r, "approved")).body.error.code).toBe("CONFLICT");
  });

  it("אם רישום ה-audit נכשל, הסטטוס אינו משתנה", async () => {
    const r = await submit(employee, { startDate: inDays(82), endDate: inDays(82) });
    await env.DB.prepare(
      "create trigger fail_audit before insert on audit_log begin select raise(abort, 'boom'); end",
    ).run();
    try {
      expect((await decide(manager, r, "approved")).status).toBe(500);
    } finally {
      await env.DB.prepare("drop trigger fail_audit").run();
    }
    expect((await employee.call("GET", `/requests/${r.id}`)).body).toMatchObject({ status: "pending", version: 1 });
  });

  it("יומן ה-audit אינו ניתן לשינוי או מחיקה", async () => {
    await expect(env.DB.prepare("update audit_log set action='x'").run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare("delete from audit_log").run()).rejects.toThrow(/append-only/);
  });
});

describe("רשימות", () => {
  it("סינון לפי תאריך, סוג וסטטוס, ודפדוף ללא כפילויות", async () => {
    const dep = await makeDepartment("רשימות");
    const [u, m] = await Promise.all([
      makeUser("ר", "employee", { memberOf: dep }),
      makeUser("מ", "admin"),
    ]);
    const [client, boss] = await Promise.all([login(u), login(m)]);
    for (let i = 1; i <= 5; i++) await submit(client, { startDate: inDays(i), endDate: inDays(i) });
    await submit(client, { type: "sick", startDate: inDays(1), endDate: inDays(9), reason: "" });

    const ids: string[] = [];
    let cursor = "";
    do {
      const page = await client.call("GET", `/requests?limit=2${cursor && `&cursor=${cursor}`}`);
      ids.push(...page.body.items.map((i: any) => i.id));
      cursor = page.body.nextCursor;
    } while (cursor);
    expect(ids.length).toBe(6);
    expect(new Set(ids).size).toBe(6);

    const range = await boss.call("GET", `/manager/requests?userId=${u.id}&from=${inDays(4)}&to=${inDays(5)}`);
    expect(range.body.items.length).toBe(3);
    expect((await boss.call("GET", `/manager/requests?userId=${u.id}&type=sick&status=pending`)).body.items.length).toBe(1);
    expect((await boss.call("GET", `/manager/requests?userId=${u.id}&status=approved`)).body.items).toEqual([]);
    expect((await boss.call("GET", "/manager/requests?status=bogus")).status).toBe(400);
  });

  it("דשבורד: מפריד בין דיווח ממתין לבקשה שאושרה להיום, ואינו חושף מיילים", async () => {
    const dep = await makeDepartment("דשבורד");
    const [u, m] = await Promise.all([
      makeUser("ד", "employee", { memberOf: dep }),
      makeUser("מ", "admin"),
    ]);
    const [client, boss] = await Promise.all([login(u), login(m)]);
    // הדשבורד כולל את כל המחלקות, ולכן נמדד ההפרש
    const before = (await boss.call("GET", "/manager/dashboard")).body;
    const a = await submit(client, { type: "late", startDate: today, endDate: today, toTime: "10:00" });
    await submit(client, { type: "sick", startDate: today, endDate: today, reason: "" });
    await submit(client, { startDate: inDays(1), endDate: inDays(2) });
    await decide(boss, a, "approved");
    const { body } = await boss.call("GET", "/manager/dashboard");
    expect(body.pendingTotal - before.pendingTotal).toBe(2);
    const added = (status: string, type: string) => {
      const get = (d: any) => d.todayCounts.find((c: any) => c.status === status && c.type === type)?.count ?? 0;
      return get(body) - get(before);
    };
    expect([added("approved", "late"), added("pending", "late")]).toEqual([1, 0]);
    expect([added("pending", "sick"), added("pending", "vacation")]).toEqual([1, 0]);
    expect(JSON.stringify(body)).not.toContain("@example.test");
  });
});
