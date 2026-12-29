import { sql, type SQL } from "drizzle-orm";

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
