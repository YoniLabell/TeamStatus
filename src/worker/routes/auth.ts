import { Hono, type Context } from "hono";
import { z } from "zod";
import { LIMITS } from "../../shared/constants";
import type { AppEnv } from "../env";
import { AppError, parse } from "../lib/errors";

/**
 * רק שלוש פעולות נחשפות. שאר נתיבי Better Auth (הרשמה, admin, עדכון משתמש) אינם נגישים מהרשת.
 * התשובה אינה כוללת את ה-session token: הוא נמצא רק ב-cookie מסוג HttpOnly.
 */
const signInBody = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(LIMITS.passwordMax),
});
const changePasswordBody = z.object({
  currentPassword: z.string().min(1).max(LIMITS.passwordMax),
  newPassword: z.string().max(LIMITS.passwordMax),
});

const ERRORS: Record<string, { message: string; field?: string }> = {
  INVALID_EMAIL_OR_PASSWORD: { message: "המייל או הסיסמה שגויים" },
  INVALID_EMAIL: { message: "המייל או הסיסמה שגויים" },
  BANNED_USER: { message: "המשתמש מושבת. יש לפנות למנהל המערכת." },
  INVALID_PASSWORD: { message: "הסיסמה הנוכחית שגויה", field: "currentPassword" },
  PASSWORD_TOO_SHORT: {
    message: `הסיסמה צריכה לכלול לפחות ${LIMITS.passwordMin} תווים`,
    field: "newPassword",
  },
  PASSWORD_UNCHANGED: { message: "יש לבחור סיסמה שונה מהנוכחית", field: "newPassword" },
};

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
    const body = parse(signInBody, await c.req.json());
    const { success } = await c.env.LOGIN_LIMITER.limit({ key: `login:${body.email}` });
    if (!success) throw tooMany();
    return forward(c, "/sign-in/email", body);
  })
  .post("/sign-out", (c) => forward(c, "/sign-out", {}))
  .post("/change-password", async (c) => {
    const body = parse(changePasswordBody, await c.req.json());
    return forward(c, "/change-password", { ...body, revokeOtherSessions: true });
  });
