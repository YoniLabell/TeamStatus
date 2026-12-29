import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isPushEndpoint } from "../../src/worker/lib/push";
import { Client, inDays, login, makeDepartment, makeUser, PASSWORD, submit } from "./helpers";

let dep: string;
let sent: { url: string; init: RequestInit }[];
let respond: (url: string) => Response;

beforeAll(async () => {
  dep = await makeDepartment("התראות");
});
beforeEach(async () => {
  await env.DB.prepare("delete from push_subscription").run();
  sent = [];
  respond = () => new Response(null, { status: 201 });
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    sent.push({ url, init: init ?? {} });
    return Promise.resolve(respond(url));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

async function device(host = "fcm.googleapis.com") {
  const { publicKey } = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", publicKey)) as ArrayBuffer);
  return {
    endpoint: `https://${host}/send/${crypto.randomUUID()}`,
    keys: { p256dh: b64(raw), auth: b64(crypto.getRandomValues(new Uint8Array(16))) },
  };
}
async function subscribed(client: Client, host?: string) {
  const body = await device(host);
  expect((await client.call("PUT", "/push", body)).status).toBe(200);
  return body.endpoint;
}
const endpoints = async () =>
  (await env.DB.prepare("select endpoint from push_subscription").all<{ endpoint: string }>()).results.map((r) => r.endpoint);
const urls = () => sent.map((s) => s.url).sort();
/** השליחה ברקע. נותנים לה זמן גם כשמצפים שלא יישלח דבר. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

describe("התראות", () => {
  it("בקשה חדשה מודיעה למנהלים בלבד, והחלטה למגיש בלבד", async () => {
    const [employee, coworker, admin, admin2] = await Promise.all([
      makeUser("ע", "employee", { memberOf: dep }).then(login),
      makeUser("ע2", "employee", { memberOf: dep }).then(login),
      makeUser("מ", "admin").then(login),
      makeUser("מ2", "admin").then(login),
    ]);
    const [e, , a, a2] = await Promise.all([subscribed(employee), subscribed(coworker), subscribed(admin), subscribed(admin2, "web.push.apple.com")]);

    const body = { startDate: inDays(3), endDate: inDays(3), clientKey: crypto.randomUUID(), reason: "סוד רפואי" };
    const r = await submit(employee, body);
    await vi.waitFor(() => expect(urls()).toEqual([a, a2].sort()));
    for (const { init } of sent) {
      const headers = new Headers(init.headers);
      expect(headers.get("content-encoding")).toBe("aes128gcm");
      expect(headers.get("authorization")).toMatch(/^vapid t=.+, k=.+/);
      expect(init.redirect).toBe("manual");
      expect(new TextDecoder().decode(init.body as Uint8Array)).not.toContain(r.id);
    }

    sent = [];
    expect((await admin.call("POST", `/requests/${r.id}/decision`, { decision: "approved", version: 1 })).status).toBe(200);
    await vi.waitFor(() => expect(urls()).toEqual([e]));

    // החלטה שנכשלה אינה שולחת דבר
    sent = [];
    expect((await admin2.call("POST", `/requests/${r.id}/decision`, { decision: "rejected", version: 1 })).status).toBe(409);
    await settle();
    expect(sent).toEqual([]);
  });

  it("הרשמה חדשה מודיעה למנהלים", async () => {
    const endpoint = await subscribed(await login(await makeUser("מ", "admin")));
    const body = { name: "נרשמת", username: `u${crypto.randomUUID().slice(0, 8)}`, password: PASSWORD, departmentId: dep };
    expect((await new Client().call("POST", "/auth/register", body)).status).toBe(201);
    await vi.waitFor(() => expect(urls()).toEqual([endpoint]));
  });

  it("יציאה, השבתה, איפוס סיסמה ומחיקה מפסיקים את ההתראות מיד", async () => {
    const admin = await login(await makeUser("מ", "admin"));
    const signedIn = async () => {
      const user = await makeUser("ע", "employee", { memberOf: dep });
      const client = await login(user);
      return { user, client, endpoint: await subscribed(client) };
    };
    const [out, banned, reset, deleted] = await Promise.all([signedIn(), signedIn(), signedIn(), signedIn()]);
    expect((await endpoints()).length).toBe(4);
    const rest = async (response: { status: number }, ...left: { endpoint: string }[]) => {
      expect(response.status).toBe(200);
      expect((await endpoints()).sort()).toEqual(left.map((d) => d.endpoint).sort());
    };
    await rest(await out.client.call("POST", "/auth/sign-out"), banned, reset, deleted);
    await rest(
      await admin.call("PUT", `/admin/users/${banned.user.id}`, {
        name: "עובד", username: banned.user.email, role: "employee", departmentId: dep, active: false,
      }),
      reset, deleted,
    );
    await rest(await admin.call("POST", `/admin/users/${reset.user.id}/reset-password`), deleted);
    await rest(await admin.call("DELETE", `/admin/users/${deleted.user.id}`));
  });

  it("מכשיר אחד לכל כניסה, וכיבוי מוחק רק אותו", async () => {
    const user = await makeUser("ע", "employee", { memberOf: dep });
    const [phone, laptop] = [await login(user), await login(user)];
    await subscribed(phone);
    const [second, other] = [await subscribed(phone), await subscribed(laptop)];
    expect((await endpoints()).sort()).toEqual([second, other].sort());
    // אותו מכשיר שעבר למשתמש אחר מפסיק להיות של הקודם
    const next = await login(await makeUser("אחרת", "employee", { memberOf: dep }));
    const keys = (await device()).keys;
    expect((await next.call("PUT", "/push", { endpoint: other, keys })).status).toBe(200);
    expect((await endpoints()).length).toBe(2);
    await phone.call("DELETE", "/push");
    expect(await endpoints()).toEqual([other]);
  });

  it("מכשיר שביטל נמחק, תקלה זמנית לא, והפעולה עצמה מצליחה בכל מקרה", async () => {
    const [employee, a, b] = await Promise.all([
      makeUser("ע", "employee", { memberOf: dep }).then(login),
      makeUser("מ", "admin").then(login),
      makeUser("מ2", "admin").then(login),
    ]);
    const gone = await subscribed(a);
    const flaky = await subscribed(b);
    respond = (url) => new Response(null, { status: url === gone ? 410 : 503 });
    await submit(employee, { startDate: inDays(4), endDate: inDays(4) });
    await vi.waitFor(async () => expect(await endpoints()).toEqual([flaky]));
    expect((await b.call("POST", "/push/test")).body.error.code).toBe("PUSH_FAILED");
    respond = () => new Response(null, { status: 201 });
    sent = [];
    expect((await b.call("POST", "/push/test")).status).toBe(200);
    expect(urls()).toEqual([flaky]);
  });

  it("רק למחוברים, ורק לכתובות של שירותי התראות", async () => {
    expect((await new Client().call("GET", "/push")).status).toBe(401);
    expect((await new Client().call("PUT", "/push", await device())).status).toBe(401);
    const client = await login(await makeUser("ע", "employee", { memberOf: dep }));
    expect((await client.call("GET", "/push")).body.publicKey).toMatch(/^[\w-]{87}$/);
    expect((await client.call("PUT", "/push", await device("evil.example"))).status).toBe(400);
    const { endpoint, keys } = await device();
    expect((await client.call("PUT", "/push", { endpoint, keys: { ...keys, p256dh: "x" } })).status).toBe(400);
    for (const bad of [
      "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://fcm.googleapis.com:8443/x",
      "https://a@fcm.googleapis.com/x", "https://evilpush.apple.com/x", "https://127.0.0.1/x", "x",
    ]) expect(isPushEndpoint(bad), bad).toBe(false);
    for (const good of ["web.push.apple.com", "updates.push.services.mozilla.com", "wns2-am3p.notify.windows.com"])
      expect(isPushEndpoint(`https://${good}/x`), good).toBe(true);
  });

  it("לפני עדכון המסד: ההתראות כבויות והאתר ממשיך לעבוד", async () => {
    const [employee, admin] = await Promise.all([
      makeUser("ע", "employee", { memberOf: dep }).then(login),
      makeUser("מ", "admin").then(login),
    ]);
    await env.DB.prepare("alter table push_subscription rename to push_subscription_off").run();
    try {
      expect((await employee.call("GET", "/push")).body).toEqual({ publicKey: null, missing: [] });
      expect((await admin.call("GET", "/push")).body).toEqual({ publicKey: null, missing: ["database"] });
      const r = await submit(employee, { startDate: inDays(6), endDate: inDays(6) });
      expect((await admin.call("POST", `/requests/${r.id}/decision`, { decision: "approved", version: 1 })).status).toBe(200);
      expect((await employee.call("POST", "/auth/sign-out")).status).toBe(200);
      await settle();
    } finally {
      await env.DB.prepare("alter table push_subscription_off rename to push_subscription").run();
    }
    expect(sent).toEqual([]);
  });
});
