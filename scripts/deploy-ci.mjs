/**
 * פקודת הפריסה של Cloudflare Workers Builds.
 * מיגרציות ופריסה רצות רק מענף ה-production. מכל ענף אחר הפקודה נעצרת לפני כל שינוי.
 */
import { fail, wrangler } from "./lib.mjs";

const PRODUCTION_BRANCH = "main";
const branch = process.env.WORKERS_CI_BRANCH;

if (process.env.WORKERS_CI !== "1") fail("הפקודה מיועדת ל-Workers Builds. לפריסה ידנית: npm run deploy");
if (branch !== PRODUCTION_BRANCH) fail(`פריסה מותרת רק מהענף ${PRODUCTION_BRANCH}, והבנייה רצה על ${branch}`);

// קודם המיגרציות: אם הן נכשלות, הגרסה הקיימת ממשיכה לשרת. לכן כל מיגרציה חייבת להתאים גם לקוד הקודם.
wrangler(["d1", "migrations", "apply", "DB", "--remote"]);
wrangler(["deploy"]);
