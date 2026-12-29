import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { PushConfig } from "../../shared/api-types";
import { toRole } from "../../shared/constants";
import { pushSubscription } from "../db/schema";
import { writeBatch } from "../db/client";
import type { AppEnv } from "../env";
import { AppError, parse } from "../lib/errors";
import { isPushEndpoint, sendPush, vapidKeys } from "../lib/push";

const subscribeBody = z.object({
  endpoint: z.string().max(2048).refine(isPushEndpoint),
  keys: z.object({
    p256dh: z.string().regex(/^[\w-]{87}=?$/),
    auth: z.string().regex(/^[\w-]{22}(==)?$/),
  }),
});

/** ההרשמה שייכת ל-session: יציאה, השבתה, איפוס סיסמה ומחיקה מבטלים אותה מעצמם */
export const pushRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const publicKey = vapidKeys(c.env)?.publicKey ?? null;
    const missing: PushConfig["missing"] = publicKey ? [] : ["key"];
    try {
      await c.var.db.select({ one: sql`1` }).from(pushSubscription).limit(1);
    } catch {
      missing.unshift("database"); // המיגרציה עוד לא הוחלה
    }
    return c.json({
      publicKey: missing.length ? null : publicKey,
      missing: toRole(c.var.user.role) === "admin" ? missing : [],
    } satisfies PushConfig);
  })
  .put("/", async (c) => {
    const { endpoint, keys } = parse(subscribeBody, await c.req.json());
    const { db, sessionId } = c.var;
    await writeBatch(db, [
      sql`delete from push_subscription where session_id = ${sessionId} or endpoint = ${endpoint}`,
      sql`insert into push_subscription (session_id, endpoint, p256dh, auth, created_at)
        values (${sessionId}, ${endpoint}, ${keys.p256dh}, ${keys.auth}, ${Date.now()})`,
    ]);
    return c.json({ ok: true });
  })
  .delete("/", async (c) => {
    await c.var.db.delete(pushSubscription).where(eq(pushSubscription.sessionId, c.var.sessionId));
    return c.json({ ok: true });
  })
  /** התראת ניסיון, רק למכשיר ששלח את הבקשה */
  .post("/test", async (c) => {
    const { success } = await c.env.LOGIN_LIMITER.limit({ key: `push:${c.var.user.id}` });
    if (!success) throw new AppError(429, "TOO_MANY", "נשלחו הרבה התראות ניסיון. נסו שוב בעוד דקה.");
    const sent = await sendPush(c, sql`s.id = ${c.var.sessionId}`, {
      title: "ההתראות פועלות",
      body: "כך ייראו העדכונים מהאתר",
      url: "/account",
      tag: "test",
    });
    if (!sent) throw new AppError(502, "PUSH_FAILED", "שליחת התראת הניסיון נכשלה. נסו לכבות את ההתראות ולהפעיל שוב.");
    return c.json({ ok: true });
  });
