/**
 * ספריית ההזדהות מחייבת שדה מייל, ולכן שם משתמש נשמר בו עם סיומת קבועה.
 * ‏`.invalid` שמורה בתקן ולעולם אינה כתובת אמיתית.
 * חשבונות שנפתחו עם מייל ממשיכים לעבוד: אצלם שם המשתמש הוא המייל, עד שמנהל המערכת משנה אותו.
 */
const SUFFIX = "@user.invalid";
export const USERNAME = { min: 3, max: 30 } as const;
export const USERNAME_HINT = "אותיות באנגלית, ספרות, נקודה, מקף או קו תחתון";

export const normalizeUsername = (value: string) => value.trim().toLowerCase();

export function isValidUsername(value: string): boolean {
  const name = normalizeUsername(value);
  return name.length >= USERNAME.min && name.length <= USERNAME.max && /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(name);
}

export function usernameToEmail(value: string): string {
  const name = normalizeUsername(value);
  return name.includes("@") ? name : name + SUFFIX;
}

export const emailToUsername = (email: string) =>
  email.endsWith(SUFFIX) ? email.slice(0, -SUFFIX.length) : email;

export const usernameError = `שם משתמש כולל ${USERNAME.min} עד ${USERNAME.max} תווים: ${USERNAME_HINT}`;
