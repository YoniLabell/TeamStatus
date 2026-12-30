import { and, asc, count, eq, gte, lte, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { ManagerDashboard, Member, MemberProfile } from "../../shared/api-types";
import { todayInIsrael } from "../../shared/dates";
import { emailToUsername } from "../../shared/username";
import { department, departmentMember, request, user } from "../db/schema";
import type { AppEnv } from "../env";
import { isAwaitingApproval, requesterExists, toRole } from "../lib/access";
import { notFound, parse } from "../lib/errors";
import { adminWrites, requireRole } from "../lib/middleware";
import { listQuery, listRequests, summarizeYear, summaryQuery } from "../lib/requests";

/** כל המחלקות. ההשוואה לרשימה, ולא "ללא תנאי", מאפשרת שימוש באינדקס לפי מחלקה. */
const anyDepartment = sql`${request.departmentId} in (select id from department)`;

export const managerRoutes = new Hono<AppEnv>()
  .use(requireRole("supervisor", "admin"))
  .use(adminWrites)
  .get("/dashboard", async (c) => {
    const { db, user: me } = c.var;
    const today = todayInIsrael();
    const toDecide = and(anyDepartment, eq(request.status, "pending"), ne(request.userId, me.id))!;
    const isToday = and(
      anyDepartment,
      requesterExists,
      lte(request.startDate, today),
      gte(request.endDate, today),
      sql`${request.status} in ('pending', 'approved')`,
    )!;
    const [pendingTotal, pending, todayCounts, todayItems] = await Promise.all([
      db.select({ value: count() }).from(request).where(toDecide),
      listRequests(db, toDecide, { limit: 20 }, "asc"),
      db
        .select({ status: request.status, type: request.type, count: count() })
        .from(request)
        .where(isToday)
        .groupBy(request.status, request.type),
      listRequests(db, isToday, { limit: 50 }, "asc"),
    ]);
    return c.json({
      today,
      pendingTotal: pendingTotal[0]?.value ?? 0,
      pending: pending.items,
      todayCounts: todayCounts as ManagerDashboard["todayCounts"],
      todayItems: todayItems.items,
    } satisfies ManagerDashboard);
  })
  .get("/requests", async (c) => {
    const query = parse(listQuery, c.req.query());
    return c.json(
      await listRequests(c.var.db, anyDepartment, query),
    );
  })
  /** סיכום שנתי של כל העובדים יחד */
  .get("/summary", async (c) => {
    const { year } = parse(summaryQuery, c.req.query());
    return c.json(await summarizeYear(c.var.db, anyDepartment, year));
  })
  .get("/members", async (c) => {
    const rows = await c.var.db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        banned: user.banned,
        role: user.role,
        banReason: user.banReason,
        departmentId: department.id,
        departmentName: department.name,
        pendingCount: sql<number>`(select count(*) from request r
          where r.user_id = ${user.id} and r.department_id = ${department.id} and r.status = 'pending')`,
      })
      .from(departmentMember)
      .innerJoin(user, eq(user.id, departmentMember.userId))
      .innerJoin(department, eq(department.id, departmentMember.departmentId))
      .where(sql`not ${isAwaitingApproval}`)
      .orderBy(asc(department.name), asc(user.name), asc(user.id))
      .limit(500);
    const items: Member[] = rows.map(({ banned, banReason, email, role, departmentId, departmentName, ...row }) => ({
      ...row,
      role: toRole({ role, banReason }),
      username: emailToUsername(email),
      active: !banned,
      department: { id: departmentId, name: departmentName },
    }));
    return c.json({ items });
  })
  .get("/members/:id", async (c) => {
    const { db } = c.var;
    const userId = c.req.param("id");
    const [row] = await db
      .select({
        id: user.id,
        name: user.name,
        banned: user.banned,
        departmentId: department.id,
        departmentName: department.name,
      })
      .from(user)
      .leftJoin(departmentMember, eq(departmentMember.userId, user.id))
      .leftJoin(department, eq(department.id, departmentMember.departmentId))
      .where(and(eq(user.id, userId), sql`not ${isAwaitingApproval}`));
    if (!row) throw notFound();
    return c.json({
      id: row.id,
      name: row.name,
      active: !row.banned,
      department:
        row.departmentId && row.departmentName ? { id: row.departmentId, name: row.departmentName } : null,
    } satisfies MemberProfile);
  })
  .get("/members/:id/summary", async (c) => {
    const { year } = parse(summaryQuery, c.req.query());
    return c.json(await summarizeYear(c.var.db, eq(request.userId, c.req.param("id")), year));
  });
