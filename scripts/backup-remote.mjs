/** ייצוא מלא של מסד ה-production לקובץ מקומי. הקובץ מכיל מידע אישי וגיבובי סיסמאות. */
import { chmodSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fail, root, wrangler } from "./lib.mjs";

const dir = join(root, "backups");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = join(dir, `team-status-${new Date().toISOString().replace(/[:.]/g, "-")}.sql`);
wrangler(["d1", "export", "DB", "--remote", "--output", file]);
if (!statSync(file, { throwIfNoEntry: false })?.size) fail("קובץ הגיבוי ריק או לא נוצר");
chmodSync(file, 0o600);
console.log(`\n✔ הגיבוי נשמר: ${file}\nהקובץ רגיש ואינו נכנס ל-Git. שמרו אותו במקום מוצפן.`);
