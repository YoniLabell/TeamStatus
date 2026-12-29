/**
 * הקמת מנהל המערכת הראשון, או איפוס סיסמה למנהל שננעל בחוץ.
 *   npm run admin:create -- --username admin --name "השם שלך" [--remote]
 *   npm run admin:reset  -- --username admin [--remote]
 *
 * הסיסמה נוצרת אקראית במחשב שלך, מוצגת פעם אחת, ומחויבת החלפה בכניסה הראשונה.
 * אין באתר עצמו שום נתיב להקמת מנהל. ההרשאה היא הגישה שלך ל-Cloudflare דרך wrangler.
 */
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { executeSql, fail, query, quote, randomPassword, usernameToEmail } from "./lib.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    username: { type: "string" },
    // לחשבונות ותיקים שנפתחו עם מייל
    email: { type: "string" },
    name: { type: "string" },
    remote: { type: "boolean", default: false },
  },
});
const [command] = positionals;
const username = (values.username ?? values.email)?.trim().toLowerCase();
const email = username && usernameToEmail(username);
const target = [values.remote ? "--remote" : "--local"];

if (!["create", "reset"].includes(command)) fail("שימוש: admin.mjs create|reset --username <שם משתמש> [--name <שם>] [--remote]");
if (!username || !(/^(?=.{3,30}$)[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(username) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username)))
  fail("חסר שם משתמש תקין (3 עד 30 תווים: אותיות באנגלית, ספרות, נקודה, מקף או קו תחתון): --username admin");

const password = randomPassword();
const hash = await hashPassword(password);
const now = Date.now();
const auditId = randomUUID();

if (command === "create") {
  const name = values.name?.trim();
  if (!name) fail('חסר שם: --name "השם שלך"');
  const id = randomUUID();
  // יצירה רק אם אין עדיין מנהל מערכת פעיל, ורק אם שם המשתמש פנוי
  executeSql(
    `INSERT INTO user (id, name, email, email_verified, created_at, updated_at, role, banned, must_change_password)
       SELECT ${quote(id)}, ${quote(name)}, ${quote(email)}, 0, ${now}, ${now}, 'admin', 0, 1
       WHERE NOT EXISTS (SELECT 1 FROM user WHERE (role = 'admin' AND banned = 0) OR email = ${quote(email)});
     INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
       SELECT ${quote(randomUUID())}, id, 'credential', id, ${quote(hash)}, ${now}, ${now} FROM user WHERE id = ${quote(id)};
     INSERT INTO audit_log (id, actor_id, entity_type, entity_id, action, created_at)
       SELECT ${quote(auditId)}, id, 'user', id, 'bootstrap_admin', ${now} FROM user WHERE id = ${quote(id)};`,
    target,
  );
} else {
  executeSql(
    `INSERT INTO audit_log (id, actor_id, entity_type, entity_id, action, created_at)
       SELECT ${quote(auditId)}, id, 'user', id, 'cli_password_reset', ${now} FROM user
       WHERE email = ${quote(email)} AND role = 'admin' AND banned = 0;
     UPDATE user SET must_change_password = 1, updated_at = ${now}
       WHERE email = ${quote(email)} AND EXISTS (SELECT 1 FROM audit_log WHERE id = ${quote(auditId)});
     UPDATE account SET password = ${quote(hash)}, updated_at = ${now}
       WHERE provider_id = 'credential' AND user_id = (SELECT entity_id FROM audit_log WHERE id = ${quote(auditId)});
     DELETE FROM session WHERE user_id = (SELECT entity_id FROM audit_log WHERE id = ${quote(auditId)});`,
    target,
  );
}

if (!query(`SELECT 1 AS ok FROM audit_log WHERE id = ${quote(auditId)}`, target).length) {
  fail(
    command === "create"
      ? "לא נוצר מנהל: כבר קיים מנהל מערכת פעיל, או ששם המשתמש תפוס. ליצירת משתמשים נוספים היכנסו לאתר."
      : "לא נמצא מנהל מערכת פעיל עם שם המשתמש הזה.",
  );
}
console.log(`
✔ ${command === "create" ? "מנהל המערכת נוצר" : "הסיסמה אופסה"} (${values.remote ? "production" : "מקומי"})
  שם משתמש:     ${username}
  סיסמה זמנית:  ${password}

הסיסמה לא תוצג שוב. בכניסה הראשונה תידרש בחירת סיסמה חדשה.`);
