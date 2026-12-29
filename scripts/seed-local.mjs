/**
 * נתוני דוגמה לפיתוח בלבד. הסקריפט כותב תמיד ל---local ואינו מקבל אפשרות אחרת.
 * אפשר להעביר --persist-to כדי לכתוב למסד מקומי נפרד (כך עושות בדיקות ה-E2E).
 */
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { executeSql, fail, query, quote } from "./lib.mjs";

const { values } = parseArgs({ options: { "persist-to": { type: "string" } } });
const target = ["--local", ...(values["persist-to"] ? ["--persist-to", values["persist-to"]] : [])];
const PASSWORD = "local-demo-only";

if (query("SELECT id FROM user LIMIT 1", target).length) {
  fail("המסד המקומי אינו ריק, ולכן לא נוספו נתוני דוגמה. להתחלה מחדש מחקו את התיקייה .wrangler/state");
}

const hash = await hashPassword(PASSWORD);
const now = Date.now();
const day = (offset) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(now + offset * 86_400_000));

const departments = { support: randomUUID(), field: randomUUID() };
const users = {
  admin: { name: "אדמין לדוגמה", role: "admin" },
  dana: { name: "דנה כהן", role: "manager", member: "support", manages: ["support"] },
  amir: { name: "אמיר לוי", role: "manager", member: "field", manages: ["field", "support"] },
  noa: { name: "נועה ישראלי", role: "employee", member: "support" },
  yossi: { name: "יוסי מזרחי", role: "employee", member: "support" },
  rana: { name: "ראנה חדאד", role: "employee", member: "field" },
};
const sql = [
  `INSERT INTO department (id, name, active, created_at) VALUES
    (${quote(departments.support)}, 'תמיכה', 1, ${now}), (${quote(departments.field)}, 'שטח', 1, ${now});`,
];
for (const [key, u] of Object.entries(users)) {
  u.id = randomUUID();
  sql.push(
    `INSERT INTO user (id, name, email, email_verified, created_at, updated_at, role, banned, must_change_password)
      VALUES (${quote(u.id)}, ${quote(u.name)}, '${key}@example.test', 0, ${now}, ${now}, '${u.role}', 0, 0);`,
    `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES ('${randomUUID()}', '${u.id}', 'credential', '${u.id}', ${quote(hash)}, ${now}, ${now});`,
  );
  if (u.member) sql.push(`INSERT INTO department_member VALUES ('${u.id}', '${departments[u.member]}');`);
  for (const d of u.manages ?? []) sql.push(`INSERT INTO department_manager VALUES ('${departments[d]}', '${u.id}');`);
}

const addRequest = (user, type, start, end, { from = null, to = null, reason = "", decision, note = null, by } = {}) => {
  const id = randomUUID();
  const created = now - 86_400_000;
  sql.push(
    `INSERT INTO request (id, user_id, department_id, type, start_date, end_date, from_time, to_time, reason, status,
      version, client_key, decided_by, decided_at, decision_note, created_at, updated_at)
      VALUES ('${id}', '${user.id}', '${departments[user.member]}', '${type}', '${day(start)}', '${day(end)}',
      ${quote(from)}, ${quote(to)}, ${quote(reason)}, '${decision ?? "pending"}', ${decision ? 2 : 1}, '${randomUUID()}',
      ${quote(by?.id ?? null)}, ${decision ? now : "NULL"}, ${quote(note)}, ${created}, ${decision ? now : created});`,
    `INSERT INTO audit_log (id, actor_id, entity_type, entity_id, action, created_at)
      VALUES ('${randomUUID()}', '${user.id}', 'request', '${id}', 'created', ${created});`,
  );
  if (decision) {
    sql.push(`INSERT INTO audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
      VALUES ('${randomUUID()}', '${by.id}', 'request', '${id}', '${decision}', ${quote(JSON.stringify({ note }))}, ${now});`);
  }
};
const { noa, yossi, rana, dana, amir } = users;
addRequest(noa, "late", 0, 0, { to: "10:30", reason: "תור לרופא שיניים" });
addRequest(yossi, "vacation", -1, 2, { reason: "חופשה משפחתית", decision: "approved", by: dana, note: "חופשה נעימה" });
addRequest(noa, "vacation", 14, 18, { reason: "טיול", decision: "rejected", by: dana, note: "אין כיסוי בשבוע הזה, נסי שבוע אחרי" });
addRequest(yossi, "early_leave", 3, 3, { from: "14:00", reason: "אסיפת הורים" });
addRequest(rana, "sick", 0, 1);
addRequest(dana, "vacation", 7, 8, { reason: "סידורים" });
addRequest(rana, "absence", 5, 5, { from: "09:00", to: "12:00", reason: "בדיקת רכב", decision: "approved", by: amir });

executeSql(sql.join("\n"), target);
console.log(`
✔ נוספו נתוני דוגמה למסד המקומי. הסיסמה של כולם: ${PASSWORD}
  admin@example.test   מנהל מערכת
  dana@example.test    מנהלת מחלקת תמיכה
  amir@example.test    מנהל שטח ותמיכה
  noa@example.test, yossi@example.test, rana@example.test   עובדים`);
