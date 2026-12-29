import type { ApiErrorBody } from "../shared/api-types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
    readonly requestId?: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 20_000;

/**
 * הצלחה מוחזרת רק אחרי אישור מהשרת. אין כאן תור, שמירה מקומית או עדכון אופטימי,
 * ולכן המסך לעולם אינו מציג פעולה כשמורה לפני שנשמרה.
 */
export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = options.method ?? "GET";
  const write = method !== "GET";
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(write
        ? { headers: { "content-type": "application/json" }, body: JSON.stringify(options.body ?? {}) }
        : {}),
    });
    data = await response.json();
  } catch {
    throw new ApiError(
      0,
      "NETWORK",
      write
        ? "לא התקבל אישור מהשרת, ולכן הפעולה לא סומנה כשמורה. בדקו את החיבור ונסו שוב."
        : "אין חיבור לשרת. בדקו את החיבור לאינטרנט ונסו שוב.",
    );
  }
  if (!response.ok) {
    const error = (data as Partial<ApiErrorBody>).error;
    throw new ApiError(
      response.status,
      error?.code ?? "UNKNOWN",
      error?.message ?? "אירעה שגיאה. נסו שוב.",
      error?.fields,
      error?.requestId,
    );
  }
  return data as T;
}

export const errorMessage = (error: unknown) =>
  error instanceof ApiError ? error.message : "אירעה שגיאה. נסו שוב.";

export const fieldErrors = (error: unknown): Record<string, string> =>
  error instanceof ApiError ? error.fields : {};

export function toQuery(params: Record<string, string | null | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? `?${text}` : "";
}
