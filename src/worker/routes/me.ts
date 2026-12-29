import { asc, count, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Me } from "../../shared/api-types";
import type { Role } from "../../shared/constants";
import { todayInIsrael } from "../../shared/dates";
import { emailToUsername } from "../../shared/username";
import { department, departmentManager, departmentMember, user as userTable } from "../db/schema";
import type { AppEnv } from "../env";
import { hasOtherManager, isAwaitingApproval } from "../lib/access";

export const meRoutes = new Hono<AppEnv>().get("/", async (c) => {
  const { db, user } = c.var;
  const columns = { id: department.id, name: department.name };
  const [memberships, managed, awaiting] = await db.batch([
    db
      .select({
        ...columns,
        hasApprover: sql<number>`${hasOtherManager(sql`${department.id}`, user.id)}`,
      })
      .from(departmentMember)
      .innerJoin(department, eq(department.id, departmentMember.departmentId))
      .where(eq(departmentMember.userId, user.id)),
    db
      .select(columns)
      .from(departmentManager)
      .innerJoin(department, eq(department.id, departmentManager.departmentId))
      .where(eq(departmentManager.userId, user.id))
      .orderBy(asc(department.name)),
    db
      .select({ value: count() })
      .from(userTable)
      .where(user.role === "admin" ? isAwaitingApproval : sql`0`),
  ]);
  const own = memberships[0];
  return c.json({
    id: user.id,
    name: user.name,
    username: emailToUsername(user.email),
    role: user.role as Role,
    mustChangePassword: user.mustChangePassword,
    department: own ? { id: own.id, name: own.name } : null,
    managedDepartments: user.role === "employee" ? [] : managed,
    hasApprover: Boolean(own?.hasApprover),
    pendingRegistrations: awaiting[0]?.value ?? 0,
    today: todayInIsrael(),
  } satisfies Me);
});
