import { sql, type SQL } from "drizzle-orm";
import { user } from "../db/schema";

/**
 * מי שנרשם בעצמו נשמר כמשתמש חסום עם הסיבה הזו, ולכן כל בדיקות החסימה חלות עליו
 * עד שמנהל מערכת מאשר אותו.
 */
export const AWAITING_APPROVAL = "awaiting_approval";
export const isAwaitingApproval = sql<number>`(${user.banned} = 1 and ${user.banReason} is ${AWAITING_APPROVAL})`;

/** מנהל מערכת מנהל את כל המחלקות. מנהל מחלקה מנהל רק מחלקות שמונה להן. */
const activeManager = (departmentId: SQL | string): SQL => sql`mu.banned = 0 and (mu.role = 'admin'
    or (mu.role = 'manager' and exists (select 1 from department_manager dm
      where dm.user_id = mu.id and dm.department_id = ${departmentId})))`;

/**
 * תנאי SQL: האם המשתמש מנהל את המחלקה.
 * נבדק בתוך השאילתה עצמה, כך שהרשאה שהוסרה באותו רגע כבר אינה תקפה.
 */
export const isManagerOf = (departmentId: SQL, userId: string): SQL => sql`exists (
  select 1 from user mu where mu.id = ${userId} and ${activeManager(departmentId)})`;

/** האם קיים מנהל פעיל אחר, שיכול להחליט בבקשות של המשתמש */
export const hasOtherManager = (departmentId: SQL | string, userId: string): SQL => sql`exists (
  select 1 from user mu where mu.id <> ${userId} and ${activeManager(departmentId)})`;
