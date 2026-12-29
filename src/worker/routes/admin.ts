import { and, asc, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type {
  AdminCalendar,
  AdminDepartment,
  AdminUser,
  AdminUserPage,
  CalendarEntry,
} from "../../shared/api-types";
import { LIMITS, ROLES } from "../../shared/constants";
import { addDays, addMonths, isValidMonth, todayInIsrael } from "../../shared/dates";
import {
  emailToUsername,
  isValidUsername,
  normalizeUsername,
  usernameToEmail,
} from "../../shared/username";
import { writeBatch, type Db } from "../db/client";
import { department, departmentManager, departmentMember, request, user } from "../db/schema";
import type { AppEnv } from "../env";
import { AWAITING_APPROVAL, isAwaitingApproval } from "../lib/access";
import { AppError, invalid, notFound, parse } from "../lib/errors";
import { requireRole } from "../lib/middleware";
import { temporaryPassword } from "../lib/temporary-password";
import { usernameField, usernameTaken } from "../lib/username";

const PAGE_SIZE = 30;
const name = z.string().trim().min(2).max(LIMITS.nameMax);
const id = z.string().min(1).max(64);

const createUserBody = z.object({
  name,
  username: usernameField,
  role: z.enum(ROLES),
  departmentId: id.nullable(),
});
const updateUserBody = z.object({
  name,
  username: z.string().max(254).transform(normalizeUsername),
  role: z.enum(ROLES),
  departmentId: id.nullable(),
  active: z.boolean(),
});
const usersQuery = z.object({
  q: z.string().trim().max(40).default(""),
  role: z.enum(ROLES).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
const calendarQuery = z.object({
  month: z.string().refine(isValidMonth).optional(),
  departmentId: id.optional(),
});
const createDepartmentBody = z.object({ name });
const updateDepartmentBody = z.object({
  name,
  active: z.boolean(),
  managerIds: z.array(id).max(20),
});

const lastAdmin = () => new AppError(409, "LAST_ADMIN", "חייב להישאר לפחות מנהל מערכת פעיל אחד");
const nameTaken = () => invalid({ name: "כבר קיימת מחלקה בשם הזה" });
const isUniqueViolation = (error: unknown) => {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (e.message.includes("UNIQUE constraint failed")) return true;
  }
  return false;
};

async function assertDepartment(db: Db, departmentId: string | null, role: string) {
  if (!departmentId) {
    if (role === "employee") throw invalid({ departmentId: "יש לשייך עובד למחלקה" });
    return;
  }
  const [found] = await db
    .select({ id: department.id })
    .from(department)
    .where(and(eq(department.id, departmentId), eq(department.active, true)));
  if (!found) throw invalid({ departmentId: "המחלקה אינה קיימת או אינה פעילה" });
}

async function loadUsers(db: Db, where: ReturnType<typeof and>, limit: number, offset = 0) {
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      awaitingApproval: isAwaitingApproval,
      mustChangePassword: user.mustChangePassword,
      departmentId: department.id,
      departmentName: department.name,
    })
    .from(user)
    .leftJoin(departmentMember, eq(departmentMember.userId, user.id))
    .leftJoin(department, eq(department.id, departmentMember.departmentId))
    .where(where)
    // מי שממתין לאישור מופיע ראשון
    .orderBy(desc(isAwaitingApproval), asc(user.name), asc(user.id))
    .limit(limit)
    .offset(offset);
  const managed = rows.length
    ? await db
        .select({ userId: departmentManager.userId, id: department.id, name: department.name })
        .from(departmentManager)
        .innerJoin(department, eq(department.id, departmentManager.departmentId))
        .where(
          inArray(
            departmentManager.userId,
            rows.map((r) => r.id),
          ),
        )
    : [];
  return rows.map(
    ({ banned, email, awaitingApproval, departmentId, departmentName, ...row }): AdminUser => ({
      ...row,
      username: emailToUsername(email),
      active: !banned,
      awaitingApproval: Boolean(awaitingApproval),
      department: departmentId && departmentName ? { id: departmentId, name: departmentName } : null,
      managedDepartments: managed
        .filter((m) => m.userId === row.id)
        .map((m) => ({ id: m.id, name: m.name })),
    }),
  );
}

async function getUser(db: Db, userId: string) {
  const [found] = await loadUsers(db, eq(user.id, userId), 1);
  if (!found) throw notFound();
  return found;
}

export const adminRoutes = new Hono<AppEnv>()
  .use(requireRole("admin"))

  .get("/users", async (c) => {
    const { q, role, page } = parse(usersQuery, c.req.query());
    const term = q.toLowerCase();
    const users = await loadUsers(
      c.var.db,
      and(
        role ? eq(user.role, role) : undefined,
        term
          ? or(
              sql`instr(lower(${user.name}), ${term}) > 0`,
              sql`instr(lower(${user.email}), ${term}) > 0`,
            )
          : undefined,
      ),
      PAGE_SIZE + 1,
      (page - 1) * PAGE_SIZE,
    );
    return c.json({
      items: users.slice(0, PAGE_SIZE),
      page,
      hasMore: users.length > PAGE_SIZE,
    } satisfies AdminUserPage);
  })

  .post("/users", async (c) => {
    const { db, auth, user: actor } = c.var;
    const body = parse(createUserBody, await c.req.json());
    await assertDepartment(db, body.departmentId, body.role);
    const email = usernameToEmail(body.username);
    const [taken] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
    if (taken) throw usernameTaken();

    const password = temporaryPassword();
    // Better Auth יוצר את המשתמש והסיסמה. המשתמש נולד מושבת ומופעל רק יחד עם השיוך וה-audit,
    // כך שכשל באמצע לעולם אינו משאיר חשבון פעיל ולא מתועד.
    const { user: created } = await auth.api.createUser({
      body: {
        email,
        name: body.name,
        password,
        role: body.role,
        data: { banned: true, mustChangePassword: true },
      },
    });
    const now = Date.now();
    const details = JSON.stringify({ role: body.role, departmentId: body.departmentId });
    await writeBatch(db, [
      sql`update user set banned = 0, updated_at = ${now} where id = ${created.id}`,
      sql`insert into department_member (user_id, department_id)
        select ${created.id}, id from department where id = ${body.departmentId}`,
      sql`insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
        values (${crypto.randomUUID()}, ${actor.id}, 'user', ${created.id}, 'created', ${details}, ${now})`,
    ]);
    return c.json({ user: await getUser(db, created.id), temporaryPassword: password }, 201);
  })

  .put("/users/:id", async (c) => {
    const { db, user: actor } = c.var;
    const userId = c.req.param("id");
    const body = parse(updateUserBody, await c.req.json());
    const before = await getUser(db, userId);
    if (userId === actor.id && (body.role !== "admin" || !body.active)) {
      throw new AppError(409, "SELF_LOCKOUT", "אי אפשר להשבית את עצמך או להסיר ממך את תפקיד הניהול");
    }
    // חשבון ותיק יכול להישאר עם המייל שלו; שם חדש חייב להיות תקין
    if (body.username !== before.username && !isValidUsername(body.username)) {
      throw invalid({ username: "שם המשתמש אינו תקין" });
    }
    // משתמש מושבת יכול להישאר במחלקה שאינה פעילה; שיוך חדש חייב להיות למחלקה פעילה
    if (
      before.awaitingApproval ||
      body.departmentId !== (before.department?.id ?? null) ||
      body.role !== before.role
    ) {
      await assertDepartment(db, body.departmentId, body.role);
    }

    const auditId = crypto.randomUUID();
    const now = Date.now();
    const action = before.awaitingApproval && body.active ? "registration_approved" : "updated";
    const applied = sql`exists (select 1 from audit_log where id = ${auditId})`;
    const details = JSON.stringify({
      before: {
        name: before.name,
        username: before.username,
        role: before.role,
        departmentId: before.department?.id ?? null,
        active: before.active,
      },
      after: body,
    });
    const staysAdmin = body.role === "admin" && body.active ? 1 : 0;
    const statements = [
      // התנאי מונע משני מנהלי מערכת להסיר זה את זה באותו רגע
      sql`
        insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
        select ${auditId}, ${actor.id}, 'user', u.id, ${action}, ${details}, ${now} from user u
        where u.id = ${userId} and (${staysAdmin} = 1 or exists (
          select 1 from user a where a.role = 'admin' and a.banned = 0 and a.id <> ${userId}))`,
      sql`
        update user set name = ${body.name}, email = ${usernameToEmail(body.username)}, role = ${body.role}, banned = ${body.active ? 0 : 1},
          ban_reason = null, updated_at = ${now} where id = ${userId} and ${applied}`,
      // השבתה מבטלת מיד את כל ה-sessions הקיימים
      sql`delete from session where user_id = ${userId} and ${body.active ? 0 : 1} = 1 and ${applied}`,
      sql`delete from department_manager where user_id = ${userId}
        and ${body.role} = 'employee' and ${applied}`,
      sql`delete from department_member where user_id = ${userId} and ${applied}`,
      sql`insert into department_member (user_id, department_id)
        select ${userId}, id from department where id = ${body.departmentId} and ${applied}`,
      // בקשות ממתינות עוברות עם המשתמש למחלקה החדשה; החלטות שהתקבלו נשארות במקומן
      sql`
        insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
        select lower(hex(randomblob(16))), ${actor.id}, 'request', r.id, 'transferred',
          json_object('fromDepartmentId', r.department_id, 'toDepartmentId', ${body.departmentId}), ${now}
        from request r where r.user_id = ${userId} and r.status = 'pending'
          and r.department_id <> ${body.departmentId} and ${applied}`,
      sql`
        update request set department_id = ${body.departmentId}, version = version + 1, updated_at = ${now}
        where user_id = ${userId} and status = 'pending'
          and department_id <> ${body.departmentId} and ${applied}`,
    ];
    try {
      const [audited] = await writeBatch(db, statements);
      if (!audited) throw lastAdmin();
    } catch (error) {
      if (isUniqueViolation(error)) throw usernameTaken();
      throw error;
    }
    return c.json(await getUser(db, userId));
  })

  /** דחיית הרשמה: הפרטים נמחקים, ונשאר רק רישום של הפעולה. חל אך ורק על מי שעוד לא אושר. */
  .post("/users/:id/reject-registration", async (c) => {
    const { db, user: actor } = c.var;
    const userId = c.req.param("id");
    const auditId = crypto.randomUUID();
    const applied = sql`exists (select 1 from audit_log where id = ${auditId})`;
    const [audited] = await writeBatch(db, [
      sql`
        insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
        select ${auditId}, ${actor.id}, 'user', id, 'registration_rejected', null, ${Date.now()} from user
        where id = ${userId} and banned = 1 and ban_reason = ${AWAITING_APPROVAL}`,
      sql`delete from department_member where user_id = ${userId} and ${applied}`,
      sql`delete from account where user_id = ${userId} and ${applied}`,
      sql`delete from user where id = ${userId} and ${applied}`,
    ]);
    if (!audited) {
      throw new AppError(409, "NOT_AWAITING", "ההרשמה כבר טופלה. רעננו את הרשימה.");
    }
    return c.json({ ok: true });
  })

  /** סטטוס לכל יום בחודש, בכל המחלקות או באחת. */
  .get("/calendar", async (c) => {
    const { db } = c.var;
    const query = parse(calendarQuery, c.req.query());
    const today = todayInIsrael();
    const month = query.month ?? today.slice(0, 7);
    const first = `${month}-01`;
    const last = addDays(`${addMonths(month, 1)}-01`, -1);
    // לא db.batch: ב-D1 הוא מאחד עמודות עם אותו שם (user.name ו-department.name)
    const [rows, members] = await Promise.all([
      db
        .select({
          id: request.id,
          userId: request.userId,
          userName: user.name,
          departmentName: department.name,
          type: request.type,
          startDate: request.startDate,
          endDate: request.endDate,
          fromTime: request.fromTime,
          toTime: request.toTime,
          status: request.status,
        })
        .from(request)
        .innerJoin(user, eq(user.id, request.userId))
        .innerJoin(department, eq(department.id, request.departmentId))
        .where(
          and(
            query.departmentId
              ? eq(request.departmentId, query.departmentId)
              : sql`${request.departmentId} in (select id from department)`,
            inArray(request.status, ["pending", "approved"]),
            // בקשה נמשכת עד maxRangeDays, ולכן אפשר לתחום את הסריקה באינדקס
            gte(request.startDate, addDays(first, -LIMITS.maxRangeDays)),
            lte(request.startDate, last),
            gte(request.endDate, first),
          ),
        )
        .orderBy(asc(user.name), asc(request.startDate), asc(request.id)),
      db
        .select({ id: user.id, name: user.name })
        .from(departmentMember)
        .innerJoin(user, eq(user.id, departmentMember.userId))
        .where(
          and(
            eq(user.banned, false),
            query.departmentId ? eq(departmentMember.departmentId, query.departmentId) : undefined,
          ),
        )
        .orderBy(asc(user.name), asc(user.id)),
    ]);
    return c.json({
      month,
      today,
      entries: rows.map(({ userId, userName, status, ...row }) => ({
        ...row,
        status: status as CalendarEntry["status"],
        requester: { id: userId, name: userName },
      })),
      members,
    } satisfies AdminCalendar);
  })

  .post("/users/:id/reset-password", async (c) => {
    const { db, auth, user: actor } = c.var;
    const userId = c.req.param("id");
    await getUser(db, userId);
    if (userId === actor.id) {
      throw new AppError(409, "SELF_RESET", "את הסיסמה שלך מחליפים במסך החשבון");
    }
    const password = temporaryPassword();
    const now = Date.now();
    // קודם חובת ההחלפה, ורק אחר כך הסיסמה: כשל באמצע אינו משאיר סיסמה זמנית כקבועה
    await db.update(user).set({ mustChangePassword: true }).where(eq(user.id, userId));
    await auth.api.setUserPassword({
      body: { userId, newPassword: password },
      headers: c.req.raw.headers,
    });
    await writeBatch(db, [
      sql`delete from session where user_id = ${userId}`,
      sql`insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
        values (${crypto.randomUUID()}, ${actor.id}, 'user', ${userId}, 'password_reset', null, ${now})`,
    ]);
    return c.json({ temporaryPassword: password });
  })

  .get("/departments", async (c) => {
    const [departments, managers] = await c.var.db.batch([
      c.var.db
        .select({
          id: department.id,
          name: department.name,
          active: department.active,
          memberCount: sql<number>`(select count(*) from department_member m
            where m.department_id = ${department.id})`,
        })
        .from(department)
        .orderBy(asc(department.name)),
      c.var.db
        .select({
          departmentId: departmentManager.departmentId,
          id: user.id,
          name: user.name,
          banned: user.banned,
        })
        .from(departmentManager)
        .innerJoin(user, eq(user.id, departmentManager.userId))
        .orderBy(asc(user.name)),
    ]);
    const items: AdminDepartment[] = departments.map((d) => ({
      ...d,
      managers: managers
        .filter((m) => m.departmentId === d.id)
        .map((m) => ({ id: m.id, name: m.name, active: !m.banned })),
    }));
    return c.json({ items });
  })

  /** משתמשים שאפשר למנות למנהלי מחלקה. מנהלי מערכת מנהלים את כולן גם בלי מינוי. */
  .get("/manager-candidates", async (c) => {
    const rows = await c.var.db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(and(eq(user.role, "manager"), eq(user.banned, false)))
      .orderBy(asc(user.name))
      .limit(500);
    return c.json({
      items: rows.map(({ email, ...row }) => ({ ...row, username: emailToUsername(email) })),
    });
  })

  .post("/departments", async (c) => {
    const { db, user: actor } = c.var;
    const body = parse(createDepartmentBody, await c.req.json());
    const departmentId = crypto.randomUUID();
    const now = Date.now();
    try {
      await writeBatch(db, [
        sql`insert into department (id, name, active, created_at)
          values (${departmentId}, ${body.name}, 1, ${now})`,
        sql`insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
          values (${crypto.randomUUID()}, ${actor.id}, 'department', ${departmentId}, 'created',
            ${JSON.stringify(body)}, ${now})`,
      ]);
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken();
      throw error;
    }
    return c.json({ id: departmentId }, 201);
  })

  .put("/departments/:id", async (c) => {
    const { db, user: actor } = c.var;
    const departmentId = c.req.param("id");
    const body = parse(updateDepartmentBody, await c.req.json());
    const [existing] = await db.select().from(department).where(eq(department.id, departmentId));
    if (!existing) throw notFound();

    const managerIds = [...new Set(body.managerIds)];
    if (managerIds.length) {
      const eligible = await db
        .select({ id: user.id })
        .from(user)
        .where(and(inArray(user.id, managerIds), inArray(user.role, ["manager", "admin"])));
      if (eligible.length !== managerIds.length) {
        throw invalid({ managerIds: "אפשר למנות רק משתמשים בתפקיד מנהל" });
      }
    }

    const auditId = crypto.randomUUID();
    const now = Date.now();
    const applied = sql`exists (select 1 from audit_log where id = ${auditId})`;
    const details = JSON.stringify({ before: existing, after: { ...body, managerIds } });
    try {
      const [audited] = await writeBatch(db, [
        sql`
          insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
          select ${auditId}, ${actor.id}, 'department', ${departmentId}, 'updated', ${details}, ${now}
          where ${body.active ? 1 : 0} = 1
            or not exists (select 1 from department_member where department_id = ${departmentId})`,
        sql`update department set name = ${body.name}, active = ${body.active ? 1 : 0}
          where id = ${departmentId} and ${applied}`,
        sql`delete from department_manager where department_id = ${departmentId} and ${applied}`,
        sql`insert into department_manager (department_id, user_id)
          select ${departmentId}, u.id from user u join json_each(${JSON.stringify(managerIds)}) j on j.value = u.id
          where u.role in ('manager', 'admin') and ${applied}`,
      ]);
      if (!audited) {
        throw new AppError(409, "DEPARTMENT_NOT_EMPTY", "אי אפשר להשבית מחלקה שמשויכים אליה משתמשים");
      }
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken();
      throw error;
    }
    return c.json({ ok: true });
  });
