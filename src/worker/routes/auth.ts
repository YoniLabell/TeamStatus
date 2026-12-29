import { and, asc, count, eq, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { LIMITS } from "../../shared/constants";
import { usernameToEmail } from "../../shared/username";
import { writeBatch } from "../db/client";
import { department, user } from "../db/schema";
import type { AppEnv } from "../env";
import { notifyAdminsOfRegistration } from "../lib/push";
import { AWAITING_APPROVAL, isAwaitingApproval } from "../lib/access";
import { AppError, invalid, parse } from "../lib/errors";
import { usernameField, usernameTaken } from "../lib/username";

/**
 * רק הפעולות שכאן נחשפות. נתיבי Better Auth המובנים (הרשמה, admin, עדכון משתמש) אינם נגישים מהרשת.
 * התשובה אינה כוללת את ה-session token: הוא נמצא רק ב-cookie מסוג HttpOnly.
 */
const signInBody = z.object({
  username: z.string().trim().max(254),
  password: z.string().min(1).max(LIMITS.passwordMax),
});
const registerBody = z.object({
  name: z.string().trim().min(2).max(LIMITS.nameMax),
  username: usernameField,
  password: z.string().max(LIMITS.passwordMax),
  departmentId: z.string().min(1).max(64).nullable(),
});
const changePasswordBody = z.object({
  currentPassword: z.string().min(1).max(LIMITS.passwordMax),
  newPassword: z.string().max(LIMITS.passwordMax),
});

const ERRORS: Record<string, { message: string; field?: string }> = {
  INVALID_EMAIL_OR_PASSWORD: { message: "שם המשתמש או הסיסמה שגויים" },
  INVALID_EMAIL: { message: "שם המשתמש או הסיסמה שגויים" },
  BANNED_USER: { message: "המשתמש מושבת. יש לפנות למנהל המערכת." },
  INVALID_PASSWORD: { message: "הסיסמה הנוכחית שגויה", field: "currentPassword" },
  PASSWORD_TOO_SHORT: {
    message: `הסיסמה צריכה לכלול לפחות ${LIMITS.passwordMin} תווים`,
    field: "newPassword",
  },
  PASSWORD_UNCHANGED: { message: "יש לבחור סיסמה שונה מהנוכחית", field: "newPassword" },
};

/** תקרה להרשמות פתוחות, כדי שהצפה אוטומטית לא תמלא את המסד */
const MAX_OPEN_REGISTRATIONS = 200;

const tooMany = () =>
  new AppError(429, "RATE_LIMITED", "יותר מדי ניסיונות. יש להמתין דקה ולנסות שוב.");

async function forward(c: Context<AppEnv>, path: string, body: unknown) {
  const headers = new Headers(c.req.raw.headers);
  headers.delete("content-length");
  const response = await c.var.auth.handler(
    new Request(new URL(`/api/auth${path}`, c.req.url), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
  if (response.status === 429) throw tooMany();
  if (!response.ok) {
    if (response.status >= 500) throw new Error(`auth handler returned ${response.status}`);
    const { code = "AUTH_FAILED" } = await response
      .json<{ code?: string }>()
      .catch(() => ({ code: undefined }));
    const known = ERRORS[code];
    throw new AppError(
      response.status === 401 ? 401 : response.status === 403 ? 403 : 400,
      code,
      known?.message ?? "הפעולה נכשלה. יש להתחבר מחדש ולנסות שוב.",
      known?.field ? { fields: { [known.field]: known.message } } : {},
    );
  }
  for (const cookie of response.headers.getSetCookie()) {
    c.header("set-cookie", cookie, { append: true });
  }
  return c.json({ ok: true });
}

export const authRoutes = new Hono<AppEnv>()
  .post("/sign-in", async (c) => {
    const { username, password } = parse(signInBody, await c.req.json());
    const email = usernameToEmail(username);
    const { success } = await c.env.LOGIN_LIMITER.limit({ key: `login:${email}` });
    if (!success) throw tooMany();
    try {
      return await forward(c, "/sign-in/email", { email, password });
    } catch (error) {
      // מגיעים לכאן רק אחרי סיסמה נכונה, ולכן אין כאן חשיפה של חשבונות
      if (error instanceof AppError && error.code === "BANNED_USER") {
        const [awaiting] = await c.var.db
          .select({ id: user.id })
          .from(user)
          .where(and(eq(user.email, email), isAwaitingApproval));
        if (awaiting) {
          throw new AppError(403, "AWAITING_APPROVAL", "ההרשמה שלך עוד ממתינה לאישור של מנהל המערכת.");
        }
      }
      throw error;
    }
  })
  /** שמות המחלקות הפעילות, לטופס ההרשמה */
  .get("/departments", async (c) => {
    const items = await c.var.db
      .select({ id: department.id, name: department.name })
      .from(department)
      .where(eq(department.active, true))
      .orderBy(asc(department.name));
    return c.json({ items });
  })
  /** הרשמה עצמית: תמיד בתפקיד עובד, ותמיד חסומה עד לאישור של מנהל מערכת */
  .post("/register", async (c) => {
    const { db, auth } = c.var;
    const body = parse(registerBody, await c.req.json());
    if (body.password.length < LIMITS.passwordMin) {
      throw invalid({ password: `הסיסמה צריכה לכלול לפחות ${LIMITS.passwordMin} תווים` });
    }
    const ip = c.req.header("cf-connecting-ip") ?? "unknown";
    const { success } = await c.env.LOGIN_LIMITER.limit({ key: `register:${ip}` });
    if (!success) throw tooMany();

    const active = await db
      .select({ id: department.id })
      .from(department)
      .where(eq(department.active, true));
    if (body.departmentId ? !active.some((d) => d.id === body.departmentId) : active.length) {
      throw invalid({ departmentId: "יש לבחור מחלקה מהרשימה" });
    }
    const [open] = await db.select({ value: count() }).from(user).where(isAwaitingApproval);
    if ((open?.value ?? 0) >= MAX_OPEN_REGISTRATIONS) {
      throw new AppError(503, "REGISTRATION_FULL", "אי אפשר להירשם כרגע. יש לפנות למנהל המערכת.");
    }
    const email = usernameToEmail(body.username);
    const taken = () => db.select({ id: user.id }).from(user).where(eq(user.email, email));
    if ((await taken()).length) throw usernameTaken();

    let userId: string;
    try {
      const { user: created } = await auth.api.createUser({
        body: {
          email,
          name: body.name,
          password: body.password,
          role: "employee",
          data: { banned: true, banReason: AWAITING_APPROVAL, mustChangePassword: false },
        },
      });
      userId = created.id;
    } catch (error) {
      // שתי הרשמות מקבילות עם אותו שם משתמש
      if ((await taken()).length) throw usernameTaken();
      throw error;
    }
    await writeBatch(db, [
      sql`insert into department_member (user_id, department_id)
        select ${userId}, id from department where id = ${body.departmentId}`,
    ]);
    notifyAdminsOfRegistration(c);
    return c.json({ ok: true }, 201);
  })
  .post("/sign-out", (c) => forward(c, "/sign-out", {}))
  .post("/change-password", async (c) => {
    const body = parse(changePasswordBody, await c.req.json());
    return forward(c, "/change-password", { ...body, revokeOtherSessions: true });
  });
