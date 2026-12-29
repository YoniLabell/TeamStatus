import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";
import { adminAc, userAc } from "better-auth/plugins/admin/access";
import { eq } from "drizzle-orm";
import { LIMITS } from "../shared/constants";
import { createDb } from "./db/client";
import * as schema from "./db/schema";
import { getPasswordHasher } from "./password-hasher";

const DAY = 60 * 60 * 24;

function buildAuth(env: Env, origin: string) {
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
    throw new Error("BETTER_AUTH_SECRET is missing or shorter than 32 characters");
  }
  const db = createDb(env.DB);

  return betterAuth({
    baseURL: origin,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    telemetry: { enabled: false },
    // בלי ארגומנטים: הם עלולים לכלול כתובות מייל
    logger: { level: "warn", log: (level, message) => console[level](`[auth] ${message}`) },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: LIMITS.passwordMin,
      maxPasswordLength: LIMITS.passwordMax,
      password: {
        hash: (password) => getPasswordHasher(env).hash(password),
        verify: ({ hash, password }) => getPasswordHasher(env).verify(hash, password),
      },
    },
    user: {
      additionalFields: {
        mustChangePassword: { type: "boolean", required: true, defaultValue: true, input: false },
      },
    },
    // אין cookie cache: כל בקשה נבדקת מול המסד, ולכן השבתה והורדת הרשאה תקפות מיד
    session: { expiresIn: DAY * 7, updateAge: DAY, cookieCache: { enabled: false } },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        // משרד שלם יוצא לרוב מכתובת IP אחת; ההגבלה לפי חשבון (LOGIN_LIMITER) הדוקה יותר
        "/sign-in/email": { window: 60, max: 20 },
        "/change-password": { window: 60, max: 5 },
      },
    },
    advanced: {
      useSecureCookies: origin.startsWith("https://"),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    hooks: {
      before: createAuthMiddleware((ctx) => {
        const body = ctx.body as { newPassword?: string; currentPassword?: string } | undefined;
        if (ctx.path === "/change-password" && body?.newPassword === body?.currentPassword) {
          throw new APIError("BAD_REQUEST", { code: "PASSWORD_UNCHANGED" });
        }
        return Promise.resolve();
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/change-password" || ctx.context.returned instanceof APIError) return;
        const userId = ctx.context.session?.user.id;
        if (!userId) return;
        const now = new Date();
        await db.batch([
          db
            .update(schema.user)
            .set({ mustChangePassword: false, updatedAt: now })
            .where(eq(schema.user.id, userId)),
          db.insert(schema.auditLog).values({
            id: crypto.randomUUID(),
            actorId: userId,
            entityType: "user",
            entityId: userId,
            action: "password_changed",
            createdAt: now,
          }),
        ]);
      }),
    },
    plugins: [
      admin({
        defaultRole: "employee",
        adminRoles: ["admin"],
        // manager: תפקיד שבוטל, שעשוי עוד להופיע במסד. אין לו הרשאות.
        roles: { employee: userAc, manager: userAc, admin: adminAc },
      }),
    ],
  });
}

export type AppAuth = ReturnType<typeof buildAuth>;
export type SessionUser = AppAuth["$Infer"]["Session"]["user"];

let cached: { origin: string; auth: AppAuth } | undefined;

/** בניית המופע יקרה יחסית ב-CPU, ולכן הוא נשמר לכל אורך חיי ה-isolate */
export function getAuth(env: Env, origin: string): AppAuth {
  if (cached?.origin !== origin) cached = { origin, auth: buildAuth(env, origin) };
  return cached.auth;
}
