import { sql, type SQL } from "drizzle-orm";
import { user } from "../db/schema";

/**
 * מי שנרשם בעצמו נשמר כמשתמש חסום עם הסיבה הזו, ולכן כל בדיקות החסימה חלות עליו
 * עד שמנהל מערכת מאשר אותו.
 */
export const AWAITING_APPROVAL = "awaiting_approval";
export const isAwaitingApproval = sql<number>`(${user.banned} = 1 and ${user.banReason} is ${AWAITING_APPROVAL})`;

/**
 * תנאי SQL: האם המשתמש הוא מנהל פעיל של המחלקה.
 * נבדק בתוך השאילתה עצמה, כך ששיוך שהוסר באותו רגע כבר אינו מקנה הרשאה.
 */
export const isManagerOf = (departmentId: SQL, userId: string): SQL => sql`exists (
  select 1 from department_manager dm join user mu on mu.id = dm.user_id
  where dm.department_id = ${departmentId} and dm.user_id = ${userId}
    and mu.banned = 0 and mu.role in ('manager', 'admin'))`;

/** האם קיים מנהל פעיל אחר, שיכול להחליט בבקשות של המשתמש */
export const hasOtherManager = (departmentId: SQL | string, userId: string): SQL => sql`exists (
  select 1 from department_manager dm join user mu on mu.id = dm.user_id
  where dm.department_id = ${departmentId} and dm.user_id <> ${userId}
    and mu.banned = 0 and mu.role in ('manager', 'admin'))`;
