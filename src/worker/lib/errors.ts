import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";

export class AppError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
    readonly extra: { fields?: Record<string, string>; requestId?: string } = {},
  ) {
    super(message);
  }
}

export const notFound = () => new AppError(404, "NOT_FOUND", "הפריט לא נמצא");
export const forbidden = () => new AppError(403, "FORBIDDEN", "אין לך הרשאה לפעולה הזו");
export const conflict = () =>
  new AppError(409, "CONFLICT", "הבקשה השתנתה בינתיים. רעננו את הנתונים כדי לראות את המצב העדכני.");
export const invalid = (fields: Record<string, string>) =>
  new AppError(400, "VALIDATION", "יש לתקן את השדות המסומנים", { fields });

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.map(String).join(".") || "_";
    fields[key] ??= "ערך לא תקין";
  }
  throw invalid(fields);
}
