import { and, asc, count, eq, gte, lte, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { ManagerDashboard, Member } from "../../shared/api-types";
import { todayInIsrael } from "../../shared/dates";
import { department, departmentManager, departmentMember, request, user } from "../db/schema";
import type { AppEnv } from "../env";
import { isAwaitingApproval } from "../lib/access";
import { parse } from "../lib/errors";
import { requireRole } from "../lib/middleware";
import { listQuery, listRequests } from "../lib/requests";

/** המחלקות שהמשתמש מנהל. התפקיד עצמו נבדק ב-requireRole בכל בקשה. */
const managed = (column: typeof request.departmentId | typeof department.id, userId: string) =>
  sql`${column} in (select ${departmentManager.departmentId} from ${departmentManager}
    where ${departmentManager.userId} = ${userId})`;

export const managerRoutes = new Hono<AppEnv>()
  .use(requireRole("manager", "admin"))
  .get("/dashboard", async (c) => {
    const { db, user: me } = c.var;
    const today = todayInIsrael();
    const inScope = managed(request.departmentId, me.id);
    const toDecide = and(inScope, eq(request.status, "pending"), ne(request.userId, me.id))!;
    const isToday = and(
      inScope,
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
      await listRequests(c.var.db, managed(request.departmentId, c.var.user.id), query),
    );
  })
  .get("/members", async (c) => {
    const rows = await c.var.db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        banned: user.banned,
        role: user.role,
        departmentId: department.id,
        departmentName: department.name,
        pendingCount: sql<number>`(select count(*) from request r
          where r.user_id = ${user.id} and r.department_id = ${department.id} and r.status = 'pending')`,
      })
      .from(departmentMember)
      .innerJoin(user, eq(user.id, departmentMember.userId))
      .innerJoin(department, eq(department.id, departmentMember.departmentId))
      .where(and(managed(department.id, c.var.user.id), sql`not ${isAwaitingApproval}`))
      .orderBy(asc(department.name), asc(user.name), asc(user.id))
      .limit(500);
    const items: Member[] = rows.map(({ banned, departmentId, departmentName, ...row }) => ({
      ...row,
      active: !banned,
      department: { id: departmentId, name: departmentName },
    }));
    return c.json({ items });
  });
