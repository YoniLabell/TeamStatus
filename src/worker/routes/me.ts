import { count, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Me } from "../../shared/api-types";
import { toRole } from "../../shared/constants";
import { todayInIsrael } from "../../shared/dates";
import { emailToUsername } from "../../shared/username";
import { department, departmentMember, user as userTable } from "../db/schema";
import type { AppEnv } from "../env";
import { hasOtherAdmin, isAwaitingApproval } from "../lib/access";

export const meRoutes = new Hono<AppEnv>().get("/", async (c) => {
  const { db, user } = c.var;
  const [memberships, awaiting] = await db.batch([
    db
      .select({
        id: department.id,
        name: department.name,
        hasApprover: sql<number>`${hasOtherAdmin(user.id)}`,
      })
      .from(departmentMember)
      .innerJoin(department, eq(department.id, departmentMember.departmentId))
      .where(eq(departmentMember.userId, user.id)),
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
    role: toRole(user.role),
    mustChangePassword: user.mustChangePassword,
    department: own ? { id: own.id, name: own.name } : null,
    hasApprover: Boolean(own?.hasApprover),
    pendingRegistrations: awaiting[0]?.value ?? 0,
    today: todayInIsrael(),
  } satisfies Me);
});
