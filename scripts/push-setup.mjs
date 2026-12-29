/**
 * הפעלת התראות, פעם אחת: מעדכן את המסד ושומר מפתח חדש כסוד ב-Cloudflare.
 *   npm run push:setup
 *   npm run push:setup -- --print     מפתח לפיתוח מקומי, להדבקה ב-.dev.vars
 *
 * המפתח נוצר במחשב שלך, עובר ישירות ל-wrangler ואינו מוצג. אם כבר קיים מפתח הוא נשמר,
 * כי החלפתו מנתקת את כל המכשירים שכבר הפעילו התראות.
 */
import { createVapidKey, wrangler } from "./lib.mjs";

const NAME = "PUSH_VAPID_KEY";

if (process.argv.includes("--print")) {
  console.log(`${NAME}=${createVapidKey()}`);
} else {
  console.log("1/2 עדכון המסד");
  wrangler(["d1", "migrations", "apply", "DB", "--remote"]);
  console.log("2/2 מפתח ההתראות");
  const output = wrangler(["secret", "list", "--format", "json"], { capture: true });
  const exists = JSON.parse(output.slice(output.indexOf("["))).some((secret) => secret.name === NAME);
  if (!exists) wrangler(["secret", "put", NAME], { input: createVapidKey() });
  console.log(`\n✔ ${exists ? "המפתח כבר היה קיים ולא הוחלף" : "המפתח נשמר"}. עכשיו מפעילים התראות באתר: החשבון שלי > הפעלת התראות.`);
}
