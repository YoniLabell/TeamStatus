import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { Client, inDays, login, makeDepartment, makeUser, submit } from "./helpers";

let dep: string;
let admin: Client, supervisor: Client, employee: Client;
let supervisorUser: { id: string; email: string }, employeeUser: { id: string; email: string };

beforeAll(async () => {
  dep = await makeDepartment("פיקוח");
  const adminUser = await makeUser("אדמין", "admin");
  supervisorUser = await makeUser("מפקחת", "supervisor", { memberOf: dep });
  employeeUser = await makeUser("עובד", "employee", { memberOf: dep });
  [admin, supervisor, employee] = (await Promise.all([adminUser, supervisorUser, employeeUser].map(login))) as [Client, Client, Client];
});

const setRole = (user: { id: string; email: string }, role: string, active = true) =>
  admin.call("PUT", `/admin/users/${user.id}`, { name: "בדיקה", username: user.email, role, departmentId: dep, active });

describe("מפקח", () => {
  it("רואה את כל מה שמנהל מערכת רואה", async () => {
    const r = await submit(employee, { startDate: inDays(3), endDate: inDays(3), reason: "סיבה" });
    expect((await supervisor.call("GET", "/me")).body.role).toBe("supervisor");
    for (const path of [
      "/manager/dashboard", "/manager/requests", "/manager/members", "/manager/summary?year=2026",
      `/manager/members/${employeeUser.id}`, `/manager/members/${employeeUser.id}/summary?year=2026`,
      "/admin/users", "/admin/departments", "/admin/calendar",
    ]) {
      const [mine, theirs] = [await supervisor.call("GET", path), await admin.call("GET", path)];
      expect(mine.status, path).toBe(200);
      expect(mine.body, path).toEqual(theirs.body);
    }
    expect((await supervisor.call("GET", `/requests/${r.id}`)).body).toMatchObject({ reason: "סיבה", canDecide: false, canEdit: false });
    expect((await admin.call("GET", `/requests/${r.id}`)).body.canDecide).toBe(true);
  });

  it("אינו יכול לשנות דבר", async () => {
    const r = await submit(employee, { startDate: inDays(5), endDate: inDays(5) });
    const user = { name: "חדש", username: "new-user", role: "admin", departmentId: dep, active: true };
    const { clientKey: _, ...edit } = { clientKey: "", type: "vacation", startDate: inDays(6), endDate: inDays(6), fromTime: null, toTime: null, reason: "x" };
    const attempts: [string, string, object?][] = [
      ["POST", `/requests/${r.id}/decision`, { decision: "approved", version: 1 }],
      ["POST", `/requests/${r.id}/cancel`, { version: 1 }],
      ["PUT", `/requests/${r.id}`, { ...edit, version: 1 }],
      ["POST", "/admin/users", user],
      ["PUT", `/admin/users/${employeeUser.id}`, user],
      ["PUT", `/admin/users/${supervisorUser.id}`, user],
      ["DELETE", `/admin/users/${employeeUser.id}`],
      ["POST", `/admin/users/${employeeUser.id}/reset-password`],
      ["POST", `/admin/users/${employeeUser.id}/reject-registration`],
      ["POST", "/admin/departments", { name: "חדשה" }],
      ["PUT", `/admin/departments/${dep}`, { name: "אחר", active: true }],
    ];
    const audits = () => env.DB.prepare("select count(*) n from audit_log").first("n");
    const before = await audits();
    for (const [method, path, body] of attempts) {
      // עריכה שייכת למגיש בלבד, ולכל אחר הבקשה "לא קיימת"
      const ownerOnly = path === `/requests/${r.id}`;
      expect((await supervisor.call(method, path, body)).status, `${method} ${path}`).toBe(ownerOnly ? 404 : 403);
    }
    expect(await audits()).toBe(before);
    expect((await employee.call("GET", `/requests/${r.id}`)).body).toMatchObject({ status: "pending", version: 1 });
  });

  it("מגיש בקשות משלו, ורק מנהל מערכת מאשר אותן", async () => {
    const r = await submit(supervisor, { startDate: inDays(8), endDate: inDays(8) });
    expect(r).toMatchObject({ canEdit: true, canDecide: false });
    expect((await supervisor.call("POST", `/requests/${r.id}/decision`, { decision: "approved", version: 1 })).status).toBe(403);
    expect((await admin.call("POST", `/requests/${r.id}/decision`, { decision: "approved", version: 1 })).status).toBe(200);
  });

  it("מינוי, הסרה והשבתה תקפים מיד, והתפקיד נשמר בהשבתה", async () => {
    const user = await makeUser("מתמנה", "employee", { memberOf: dep });
    const client = await login(user);
    const view = async () => (await client.call("GET", "/manager/requests")).status;
    expect(await view()).toBe(403);
    expect((await setRole(user, "supervisor")).body).toMatchObject({ role: "supervisor", active: true });
    expect(await view()).toBe(200);
    expect((await setRole(user, "employee")).body.role).toBe("employee");
    expect(await view()).toBe(403);
    await setRole(user, "supervisor");
    expect((await setRole(user, "supervisor", false)).body).toMatchObject({ role: "supervisor", active: false, awaitingApproval: false });
    expect(await view()).toBe(401);
    const created = await admin.call("POST", "/admin/users", { name: "חדשה", username: "sup-new", role: "supervisor", departmentId: null });
    expect(created.body.user).toMatchObject({ role: "supervisor", department: null, active: true });
    expect((await setRole(user, "manager")).status).toBe(400);
  });
});
