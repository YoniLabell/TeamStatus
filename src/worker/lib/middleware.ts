import { createMiddleware } from "hono/factory";
import type { Role } from "../../shared/constants";
import type { AppEnv } from "../env";
import { toRole } from "./access";
import { AppError, forbidden } from "./errors";

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * הגנת CSRF, בנוסף ל-SameSite=Lax ולבדיקת ה-Origin של Better Auth:
 * רק JSON, ורק מאותו origin. JSON ממקור זר מחייב preflight, שהשרת אינו מאשר.
 */
export const sameOriginJson = createMiddleware<AppEnv>(async (c, next) => {
  if (UNSAFE.has(c.req.method)) {
    const site = c.req.header("sec-fetch-site");
    if (
      c.req.header("origin") !== new URL(c.req.url).origin ||
      (site !== undefined && site !== "same-origin")
    ) {
      throw new AppError(403, "BAD_ORIGIN", "הבקשה נחסמה מטעמי אבטחה");
    }
    if (!c.req.header("content-type")?.toLowerCase().startsWith("application/json")) {
      throw new AppError(415, "JSON_REQUIRED", "נדרש תוכן מסוג JSON");
    }
  }
  await next();
});

/** ה-session והמשתמש נקראים מהמסד בכל בקשה */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const { response, headers } = await c.var.auth.api.getSession({
    headers: c.req.raw.headers,
    returnHeaders: true,
  });
  if (!response || response.user.banned) {
    throw new AppError(401, "UNAUTHENTICATED", "יש להתחבר מחדש");
  }
  c.set("user", response.user);
  c.set("sessionId", response.session.id);
  await next();
  // חידוש תוקף של session פעיל
  for (const cookie of headers.getSetCookie()) c.res.headers.append("set-cookie", cookie);
});

export const requirePasswordChanged = createMiddleware<AppEnv>(async (c, next) => {
  if (c.var.user.mustChangePassword) {
    throw new AppError(403, "PASSWORD_CHANGE_REQUIRED", "יש להחליף את הסיסמה הראשונית");
  }
  await next();
});

export const requireRole = (...roles: Role[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!roles.includes(toRole(c.var.user))) throw forbidden();
    await next();
  });

/** קריאה בלבד למפקח. חל על כל נתיב שמשנה משהו, גם כזה שיתווסף בעתיד. */
export const adminWrites = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.method !== "GET" && toRole(c.var.user) !== "admin") throw forbidden();
  await next();
});
