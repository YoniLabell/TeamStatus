import type { Me, PushConfig } from "../shared/api-types";
import { api } from "./api";

/** מי הפעיל התראות במכשיר הזה. מונע רישום של משתמש אחר שנכנס מאותו דפדפן. */
const OWNER = "push-user";

const owner = {
  get: () => {
    try {
      return localStorage.getItem(OWNER);
    } catch {
      return null;
    }
  },
  set: (id: string | null) => {
    try {
      if (id) localStorage.setItem(OWNER, id);
      else localStorage.removeItem(OWNER);
    } catch {
      /* אחסון חסום: ההתראות יעבדו עד הכניסה הבאה */
    }
  },
};

export const pushSupported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const existing = async () =>
  (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null;

const base64Url = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

/** רושם את המכשיר בדפדפן ובשרת. ה-service worker נטען רק למי שהפעיל התראות. */
async function register(publicKey: string) {
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  let subscription = await pushManager.getSubscription();
  const key = subscription?.options.applicationServerKey;
  if (subscription && key && base64Url(key) !== publicKey) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  const { endpoint, keys } = subscription.toJSON();
  await api("/push", { method: "PUT", body: { endpoint, keys } });
}

/**
 * מפתח חדש לאתר, להדבקה כסוד PUSH_VAPID_KEY ב-Cloudflare: <ציבורי>.<פרטי>.
 * נוצר בדפדפן ומועתק בלבד: אינו נשלח לשרת, אינו נשמר ואינו מוצג.
 */
export async function createPushKey(): Promise<string> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = base64Url(await crypto.subtle.exportKey("raw", pair.publicKey));
  const { d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (!d) throw new Error("no private key");
  return `${publicKey}.${d}`;
}

export interface PushState extends PushConfig {
  enabled: boolean;
}

export async function getPushState(me: Me): Promise<PushState> {
  const config = await api<PushConfig>("/push");
  const enabled = Notification.permission === "granted" && owner.get() === me.id && Boolean(await existing());
  return { ...config, enabled };
}

/** מחזיר false אם המשתמש לא אישר התראות בדפדפן */
export async function enablePush(me: Me, publicKey: string): Promise<boolean> {
  // חייב להיות ראשון: ספארי מציג את החלון רק כתגובה ישירה ללחיצה
  if ((await Notification.requestPermission()) !== "granted") return false;
  await register(publicKey);
  owner.set(me.id);
  return true;
}

export async function disablePush() {
  await api("/push", { method: "DELETE" });
  await forgetPush();
}

/** מנתק את המכשיר עצמו. בשרת הרישום נמחק יחד עם ה-session. */
export async function forgetPush() {
  owner.set(null);
  if (!pushSupported()) return;
  try {
    await (await existing())?.unsubscribe();
  } catch {
    /* הרישום בשרת כבר נמחק, ולכן לא יישלחו התראות */
  }
}

/** אחרי כניסה מחדש או החלפת סיסמה ה-session חדש, ולכן מחדשים את הרישום של מי שכבר הפעיל */
export async function syncPush(me: Me) {
  if (!pushSupported() || !owner.get()) return;
  if (owner.get() !== me.id) return forgetPush();
  if (Notification.permission !== "granted") return;
  try {
    const { publicKey } = await api<PushConfig>("/push");
    if (publicKey) await register(publicKey);
  } catch {
    /* ננסה שוב בטעינה הבאה */
  }
}
