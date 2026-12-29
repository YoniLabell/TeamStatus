import type { SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";
import * as schema from "./schema";

export const createDb = (d1: D1Database) => drizzle(d1, { schema });
export type Db = ReturnType<typeof createDb>;

const dialect = new SQLiteAsyncDialect();

/**
 * מריץ פקודות כתיבה כטרנזקציה אחת של D1: או שכולן נשמרות, או שאף אחת.
 * ‏`db.batch` של Drizzle 0.45 אינו תומך ב-`db.run(sql)` עם פרמטרים, ולכן הקומפילציה נעשית כאן.
 * כל הערכים עוברים כפרמטרים (bind). מוחזר מספר השורות ששינתה כל פקודה.
 */
export async function writeBatch(db: Db, statements: SQL[]): Promise<number[]> {
  const results = await db.$client.batch(
    statements.map((statement) => {
      const query = dialect.sqlToQuery(statement);
      return db.$client.prepare(query.sql).bind(...query.params);
    }),
  );
  return results.map((result) => result.meta.changes);
}
