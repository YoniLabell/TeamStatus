import { sql, type SQL } from "drizzle-orm";
import { user } from "../db/schema";

/**
 * מי שנרשם בעצמו נשמר כמשתמש חסום עם הסיבה הזו, ולכן כל בדיקות החסימה חלות עליו
 * עד שמנהל מערכת מאשר אותו.
 */
export const AWAITING_APPROVAL = "awaiting_approval";
export const isAwaitingApproval = sql<number>`(${user.banned} = 1 and ${user.banReason} is ${AWAITING_APPROVAL})`;

/**
 * תנאי SQL: האם המשתמש הוא מנהל מערכת פעיל.
 * נבדק בתוך השאילתה עצמה, כך שהרשאה שהוסרה באותו רגע כבר אינה תקפה.
 */
export const isActiveAdmin = (userId: string): SQL => sql`exists (
  select 1 from user a where a.id = ${userId} and a.banned = 0 and a.role = 'admin')`;

/** האם קיים מנהל מערכת פעיל אחר, שיכול להחליט בבקשות של המשתמש */
export const hasOtherAdmin = (userId: string): SQL => sql`exists (
  select 1 from user a where a.id <> ${userId} and a.banned = 0 and a.role = 'admin')`;
