import { fileURLToPath } from "node:url";

/**
 * ‏Better Auth כוללת שני מימושים של אותו scrypt: אחד על node:crypto ואחד ב-JavaScript טהור.
 * ה-bundler של Workers אינו בוחר בתנאי "node" ולכן מקבל את המימוש האיטי.
 * Workers תומך ב-node:crypto, ולכן אנחנו מכוונים למימוש ה-native של אותה ספרייה.
 * הפרמטרים ופורמט הגיבוב זהים, כך שהאבטחה אינה משתנה.
 */
export const nativeScryptAlias = {
  "@better-auth/utils/password": fileURLToPath(
    new URL("../node_modules/@better-auth/utils/dist/password.node.mjs", import.meta.url),
  ),
};
