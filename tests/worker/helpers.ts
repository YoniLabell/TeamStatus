import { fromRole } from "../../src/worker/lib/access";
import { env, exports } from "cloudflare:workers";
import { hashPassword } from "better-auth/crypto";
import type { RequestDetail } from "../../src/shared/api-types";
import type { Role } from "../../src/shared/constants";
import { addDays, todayInIsrael } from "../../src/shared/dates";

export const ORIGIN = "https://team.test";
export const PASSWORD = "Correct-Horse-1";
export const today = todayInIsrael();
export const inDays = (n: number) => addDays(today, n);

let hash: Promise<string> | undefined;
let ip = 0;

export async function makeDepartment(name: string) {
  const id = crypto.randomUUID();
  await env.DB.prepare("insert into department (id, name, active, created_at) values (?, ?, 1, ?)")
    .bind(id, `${name} ${id.slice(0, 6)}`, Date.now())
    .run();
  return id;
}

export async function makeUser(
  name: string,
  /** "manager" הוא תפקיד שבוטל ועשוי עוד להופיע במסד */
  role: Role | "manager",
  opts: { memberOf?: string; manages?: string[]; mustChange?: boolean } = {},
) {
  hash ??= hashPassword(PASSWORD);
  const id = crypto.randomUUID();
  const email = `${id}@example.test`;
  const now = Date.now();
  const stored = role === "manager" ? { role, banReason: null } : fromRole(role);
  const statements = [
    env.DB.prepare(
      `insert into user (id, name, email, email_verified, created_at, updated_at, role, banned, ban_reason, must_change_password)
       values (?, ?, ?, 0, ?, ?, ?, 0, ?, ?)`,
    ).bind(id, name, email, now, now, stored.role, stored.banReason, opts.mustChange ? 1 : 0),
    env.DB.prepare(
      `insert into account (id, account_id, provider_id, user_id, password, created_at, updated_at)
       values (?, ?, 'credential', ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), id, id, await hash, now, now),
  ];
  if (opts.memberOf) {
    statements.push(
      env.DB.prepare("insert into department_member (user_id, department_id) values (?, ?)").bind(id, opts.memberOf),
    );
  }
  for (const dep of opts.manages ?? []) {
    statements.push(
      env.DB.prepare("insert into department_manager (department_id, user_id) values (?, ?)").bind(dep, id),
    );
  }
  await env.DB.batch(statements);
  return { id, email, name };
}

export class Client {
  cookie = "";
  readonly ip = `10.0.${ip >> 8}.${ip++ & 255}`;

  async call<T = any>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; body: T; headers: Headers }> {
    const response = await exports.default.fetch(
      new Request(`${ORIGIN}/api${path}`, {
        method,
        headers: {
          "cf-connecting-ip": this.ip,
          ...(this.cookie ? { cookie: this.cookie } : {}),
          ...(method !== "GET" ? { origin: ORIGIN, "content-type": "application/json" } : {}),
          ...headers,
        },
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
      }),
    );
    for (const cookie of response.headers.getSetCookie()) {
      if (cookie.includes("session_token=")) this.cookie = cookie.split(";")[0]!;
    }
    return { status: response.status, body: (await response.json()) as T, headers: response.headers };
  }

  signIn(username: string, password = PASSWORD) {
    return this.call("POST", "/auth/sign-in", { username, password });
  }
}

export async function login(user: { email: string }) {
  const client = new Client();
  const result = await client.signIn(user.email);
  if (result.status !== 200) throw new Error(`sign-in failed: ${JSON.stringify(result.body)}`);
  return client;
}

export const vacation = (overrides: Record<string, unknown> = {}) => ({
  type: "vacation",
  startDate: inDays(3),
  endDate: inDays(4),
  fromTime: null,
  toTime: null,
  reason: "טיול משפחתי",
  clientKey: crypto.randomUUID(),
  ...overrides,
});

export async function submit(client: Client, overrides: Record<string, unknown> = {}) {
  const result = await client.call<RequestDetail>("POST", "/requests", vacation(overrides));
  if (result.status !== 201) throw new Error(`submit failed: ${JSON.stringify(result.body)}`);
  return result.body;
}

export const auditActions = async (entityId: string) =>
  (
    await env.DB.prepare("select action from audit_log where entity_id = ? order by created_at, rowid")
      .bind(entityId)
      .all<{ action: string }>()
  ).results.map((r) => r.action);

/** מי שהגיש בקשה כעובד ואחר כך מונה למנהל מערכת. רק כך יש למנהל בקשה משלו. */
export async function promotedWithRequest(departmentId: string, overrides: Record<string, unknown> = {}) {
  const user = await makeUser("קודם", "employee", { memberOf: departmentId });
  const client = await login(user);
  const { id } = await submit(client, overrides);
  await env.DB.prepare("update user set role = 'admin' where id = ?").bind(user.id).run();
  const { body } = await client.call<RequestDetail>("GET", `/requests/${id}`);
  return { client, request: body };
}

/** מונה הניסיונות מתאפס במעבר דקה. מי שסופר ניסיונות לא מתחיל רגע לפניו. */
export async function awayFromMinuteEnd() {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 8_000) await new Promise((resolve) => setTimeout(resolve, left + 50));
}
