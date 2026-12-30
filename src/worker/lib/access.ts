import { sql, type SQL } from "drizzle-orm";
import type { Role } from "../../shared/constants";
import { request, user } from "../db/schema";

/**
 * מי שנרשם בעצמו נשמר כמשתמש חסום עם הסיבה הזו, ולכן כל בדיקות החסימה חלות עליו
 * עד שמנהל מערכת מאשר אותו.
 */
export const AWAITING_APPROVAL = "awaiting_approval";
export const isAwaitingApproval = sql<number>`(${user.banned} = 1 and ${user.banReason} is ${AWAITING_APPROVAL})`;

/**
 * משתמש שנמחק. השורה עצמה נשארת, חסומה ובלי פרטי כניסה, כי היסטוריית הבקשות ויומן הפעולות
 * (שאי אפשר לשנות) מפנים אליה.
 */
export const DELETED = "deleted";
export const isDeleted = sql<number>`(${user.banReason} is ${DELETED})`;
/** בקשות של מי שנמחק נשארות בהיסטוריה, אבל לא בתמונת המצב היומית */
export const requesterExists = sql`${request.userId} not in (select id from user where ban_reason = ${DELETED})`;

/**
 * מפקח נשמר כתפקיד "manager" יחד עם הסימון הזה. כך לא נדרש שינוי של הטבלה, ומי שנשאר במסד
 * מתפקיד מנהל המחלקה שבוטל (בלי הסימון) הוא עובד רגיל ואינו מקבל הרשאת צפייה מעצמו.
 */
export const SUPERVISOR = "supervisor";

export const toRole = (stored: { role?: string | null; banReason?: string | null }): Role =>
  stored.role === "admin" ? "admin" : stored.role === "manager" && stored.banReason === SUPERVISOR ? "supervisor" : "employee";

export const fromRole = (role: Role) => ({
  role: role === "supervisor" ? ("manager" as const) : role,
  banReason: role === "supervisor" ? SUPERVISOR : null,
});

/** תנאי SQL: מי שרואה את כל הבקשות, כלומר מנהל מערכת או מפקח פעיל */
export const isActiveViewer = (userId: string): SQL => sql`exists (
  select 1 from user a where a.id = ${userId} and a.banned = 0
    and (a.role = 'admin' or (a.role = 'manager' and a.ban_reason = ${SUPERVISOR})))`;

/**
 * תנאי SQL: האם המשתמש הוא מנהל מערכת פעיל.
 * נבדק בתוך השאילתה עצמה, כך שהרשאה שהוסרה באותו רגע כבר אינה תקפה.
 */
export const isActiveAdmin = (userId: string): SQL => sql`exists (
  select 1 from user a where a.id = ${userId} and a.banned = 0 and a.role = 'admin')`;
