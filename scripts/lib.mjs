import { spawnSync } from "node:child_process";
import { createECDH, randomInt } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const wranglerBin = join(root, "node_modules", "wrangler", "bin", "wrangler.js");

/** מריץ wrangler מתוך הפרויקט, בלי shell, כך שאין צורך להגן על ארגומנטים */
export function wrangler(args, { capture = false, input } = {}) {
  const result = spawnSync(process.execPath, [wranglerBin, ...args], {
    cwd: root,
    encoding: "utf8",
    input,
    stdio: capture ? ["inherit", "pipe", "pipe"] : [input === undefined ? "inherit" : "pipe", "inherit", "inherit"],
  });
  if (result.status !== 0) {
    if (capture) console.error(result.stdout, result.stderr);
    fail(`הפקודה wrangler ${args.slice(0, 3).join(" ")} נכשלה`);
  }
  return result.stdout ?? "";
}

export function fail(message) {
  console.error(`\n✘ ${message}`);
  process.exit(1);
}

export const quote = (value) => (value === null ? "NULL" : `'${String(value).replaceAll("'", "''")}'`);

/** מריץ SQL דרך קובץ זמני, כך שגיבובי סיסמאות אינם מופיעים בשורת הפקודה או בהיסטוריה */
export function executeSql(sql, target) {
  const dir = mkdtempSync(join(tmpdir(), "team-status-"));
  try {
    const file = join(dir, "statements.sql");
    writeFileSync(file, sql, { mode: 0o600 });
    wrangler(["d1", "execute", "DB", ...target, "--yes", "--file", file], { capture: true });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function query(sql, target) {
  const output = wrangler(["d1", "execute", "DB", ...target, "--json", "--command", sql], { capture: true });
  return JSON.parse(output.slice(output.indexOf("["))).flatMap((r) => r.results);
}

/** זהה ל-src/shared/username.ts: שם משתמש נשמר בשדה המייל עם סיומת קבועה */
export const usernameToEmail = (value) => {
  const name = value.trim().toLowerCase();
  return name.includes("@") ? name : `${name}@user.invalid`;
};

/** זוג מפתחות VAPID (P-256) שמזהה את האתר מול שירותי ההתראות: <ציבורי>.<פרטי> */
export function createVapidKey() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  // מספר פרטי קצר מ-32 בתים מרופד באפסים, כפי שדורש JWK
  const d = Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32);
  return `${ecdh.getPublicKey("base64url")}.${d.toString("base64url")}`;
}

export function randomPassword() {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const chars = Array.from({ length: 16 }, () => alphabet[randomInt(alphabet.length)]).join("");
  return chars.match(/.{4}/g).join("-");
}
