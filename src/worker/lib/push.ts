import { buildPushPayload } from "@block65/webcrypto-web-push";
import { eq, sql, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import { pushSubscription } from "../db/schema";
import type { AppEnv } from "../env";

export interface PushMessage {
  title: string;
  body: string;
  /** נתיב פנימי שנפתח בלחיצה */
  url: string;
  /** התראה חדשה עם אותו tag מחליפה את הקודמת במקום להצטבר */
  tag: string;
}

/** מגבלת הבקשות היוצאות ב-Workers Free היא 50 לכל בקשה */
const MAX_DEVICES = 40;
const TTL_SECONDS = 24 * 60 * 60;

/** הסוד נשמר כזוג אחד: <מפתח ציבורי>.<מפתח פרטי>. בלעדיו ההתראות פשוט כבויות. */
export function vapidKeys(env: Env): { publicKey: string; privateKey: string } | null {
  const [publicKey, privateKey] = env.PUSH_VAPID_KEY?.trim().split(".") ?? [];
  return publicKey && privateKey ? { publicKey, privateKey } : null;
}

const PUSH_HOSTS = ["fcm.googleapis.com", "jmt17.google.com", "updates.push.services.mozilla.com"];
const PUSH_DOMAINS = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

/** השרת פונה לכתובת שהדפדפן מסר, ולכן מותרות רק כתובות של שירותי ההתראות עצמם */
export function isPushEndpoint(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol, hostname, port, username, password } = new URL(value);
  return (
    protocol === "https:" && !port && !username && !password &&
    (PUSH_HOSTS.includes(hostname) || PUSH_DOMAINS.some((domain) => hostname.endsWith(domain)))
  );
}

/** שולח לכל המכשירים שמתאימים לתנאי, ומחזיר כמה שירותי התראות קיבלו את ההודעה */
export async function sendPush(c: Context<AppEnv>, audience: SQL, message: PushMessage): Promise<number> {
  const keys = vapidKeys(c.env);
  if (!keys) return 0;
  const { db } = c.var;
  const vapid = { ...keys, subject: new URL(c.req.url).origin };
  const devices = await db.all<{ sessionId: string; endpoint: string; p256dh: string; auth: string }>(sql`
    select p.session_id as sessionId, p.endpoint, p.p256dh, p.auth
    from push_subscription p join session s on s.id = p.session_id join user u on u.id = s.user_id
    where u.banned = 0 and ${audience} order by p.created_at desc limit ${MAX_DEVICES}`);
  const results = await Promise.allSettled(
    devices.map(async ({ sessionId, endpoint, p256dh, auth }) => {
      const payload = await buildPushPayload(
        { data: { ...message }, options: { ttl: TTL_SECONDS, urgency: "high" } },
        { endpoint, expirationTime: null, keys: { p256dh, auth } },
        vapid,
      );
      const response = await fetch(endpoint, {
        ...payload,
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      await response.body?.cancel();
      if (response.ok) return;
      // המכשיר ביטל את ההרשמה
      if (response.status === 404 || response.status === 410) {
        await db.delete(pushSubscription).where(eq(pushSubscription.sessionId, sessionId));
      }
      throw new Error(`${new URL(endpoint).hostname} ${response.status}`);
    }),
  );
  // בלי כתובת המכשיר ובלי תוכן ההודעה
  for (const r of results) if (r.status === "rejected") console.warn("push failed", (r.reason as Error).message);
  return results.filter((r) => r.status === "fulfilled").length;
}

/** שליחה ברקע. כשל בהתראה לעולם אינו מכשיל את הפעולה עצמה. */
function notify(c: Context<AppEnv>, audience: SQL, message: PushMessage) {
  c.executionCtx.waitUntil(
    sendPush(c, audience, message).catch((error: unknown) => {
      console.warn("push unavailable", error instanceof Error ? error.name : "unknown");
    }),
  );
}

// ההתראה מוצגת גם על מסך נעול, ולכן אין בה שם, סוג בקשה, סיבה או החלטה.

export const notifyAdminsOfRequest = (c: Context<AppEnv>, requestId: string) =>
  notify(c, sql`u.role = 'admin'`, {
    title: "בקשה חדשה",
    body: "יש בקשה חדשה שממתינה לאישור",
    url: `/requests/${requestId}`,
    tag: `request-${requestId}`,
  });

export const notifyAdminsOfRegistration = (c: Context<AppEnv>) =>
  notify(c, sql`u.role = 'admin'`, {
    title: "הרשמה חדשה",
    body: "עובד חדש נרשם וממתין לאישור",
    url: "/admin/users",
    tag: "registration",
  });

export const notifyRequesterOfDecision = (c: Context<AppEnv>, requestId: string, requesterId: string) =>
  notify(c, sql`u.id = ${requesterId}`, {
    title: "עדכון בבקשה שלך",
    body: "התקבלה החלטה בבקשה שלך",
    url: `/requests/${requestId}`,
    tag: `request-${requestId}`,
  });
