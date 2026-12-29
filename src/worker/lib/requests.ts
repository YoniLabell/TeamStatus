import { and, asc, desc, eq, gte, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type {
  HistoryAction,
  RequestDetail,
  RequestPage,
  RequestSummary,
  YearSummary,
} from "../../shared/api-types";
import { LIMITS, REQUEST_STATUSES, REQUEST_TYPES } from "../../shared/constants";
import { isValidDate, todayInIsrael } from "../../shared/dates";
import {
  normalizeRequest,
  validateRequest,
  type FieldErrors,
  type RequestInput,
} from "../../shared/request-rules";
import { writeBatch, type Db } from "../db/client";
import { auditLog, department, request, user } from "../db/schema";
import { isManagerOf } from "./access";
import { AppError, conflict, forbidden, invalid, notFound } from "./errors";

/* ---------- קלט ---------- */

const time = z.string().max(5).nullish().transform((v) => v || null);

export const requestBody = z.object({
  type: z.enum(REQUEST_TYPES),
  startDate: z.string().max(10),
  endDate: z.string().max(10),
  fromTime: time,
  toTime: time,
  reason: z.string().max(LIMITS.reasonMax * 2),
});
export const createBody = requestBody.extend({ clientKey: z.uuid() });
export const editBody = requestBody.extend({ version: z.int().positive() });
export const cancelBody = z.object({ version: z.int().positive() });
export const decisionBody = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(LIMITS.noteMax).nullish(),
  version: z.int().positive(),
});

const date = z.string().refine(isValidDate).optional();
export const listQuery = z.object({
  from: date,
  to: date,
  type: z.enum(REQUEST_TYPES).optional(),
  status: z.enum(REQUEST_STATUSES).optional(),
  userId: z.string().max(64).optional(),
  cursor: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}_[\w-]{1,64}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(LIMITS.pageSize),
});
type ListQuery = z.output<typeof listQuery>;

function checked(input: RequestInput, previousStart?: string): RequestInput {
  const value = normalizeRequest(input);
  const errors: FieldErrors = validateRequest(value, todayInIsrael(), previousStart);
  if (Object.keys(errors).length) throw invalid(errors);
  return value;
}

/* ---------- קריאה ---------- */

const summaryColumns = {
  id: request.id,
  userId: request.userId,
  userName: user.name,
  departmentId: request.departmentId,
  departmentName: department.name,
  type: request.type,
  startDate: request.startDate,
  endDate: request.endDate,
  fromTime: request.fromTime,
  toTime: request.toTime,
  reason: request.reason,
  status: request.status,
  version: request.version,
  createdAt: request.createdAt,
  updatedAt: request.updatedAt,
};

const selectSummaries = (db: Db) =>
  db
    .select(summaryColumns)
    .from(request)
    .innerJoin(user, eq(user.id, request.userId))
    .innerJoin(department, eq(department.id, request.departmentId));

type SummaryRow = Awaited<ReturnType<typeof selectSummaries>>[number];

function toSummary(row: SummaryRow): RequestSummary {
  const { userId, userName, departmentId, departmentName, createdAt, updatedAt, ...rest } = row;
  return {
    ...rest,
    requester: { id: userId, name: userName },
    department: { id: departmentId, name: departmentName },
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

export async function listRequests(
  db: Db,
  scope: SQL,
  query: ListQuery,
  order: "asc" | "desc" = "desc",
): Promise<RequestPage> {
  const [cursorDate, cursorId] = query.cursor
    ? [query.cursor.slice(0, 10), query.cursor.slice(11)]
    : [];
  const past = order === "desc" ? sql.raw("<") : sql.raw(">");
  const direction = order === "desc" ? desc : asc;
  const rows = await selectSummaries(db)
    .where(
      and(
        scope,
        // חפיפה: כל בקשה שנוגעת בטווח המבוקש
        query.from ? gte(request.endDate, query.from) : undefined,
        query.to ? lte(request.startDate, query.to) : undefined,
        query.type ? eq(request.type, query.type) : undefined,
        query.status ? eq(request.status, query.status) : undefined,
        query.userId ? eq(request.userId, query.userId) : undefined,
        cursorDate
          ? sql`(${request.startDate}, ${request.id}) ${past} (${cursorDate}, ${cursorId})`
          : undefined,
      ),
    )
    .orderBy(direction(request.startDate), direction(request.id))
    .limit(query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(toSummary),
    nextCursor: rows.length > query.limit && last ? `${last.startDate}_${last.id}` : null,
  };
}

export const summaryQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100) });

/** סיכום של כל הבקשות שנוגעות בשנה. ימים מחוץ לשנה אינם נספרים. */
export async function summarizeYear(db: Db, scope: SQL, year: number): Promise<YearSummary> {
  const [first, last] = [`${year}-01-01`, `${year}-12-31`];
  const rows = await db
    .select({
      type: request.type,
      status: request.status,
      count: sql<number>`count(*)`,
      days: sql<number>`cast(sum(case when ${request.fromTime} is null and ${request.toTime} is null
        then julianday(min(${request.endDate}, ${last})) - julianday(max(${request.startDate}, ${first})) + 1
        else 0 end) as integer)`,
    })
    .from(request)
    .where(and(scope, lte(request.startDate, last), gte(request.endDate, first)))
    .groupBy(request.type, request.status);
  return { year, rows };
}

/** הבקשה נגישה רק למגיש ולמי שמנהל את המחלקה שלה. לכל השאר היא "לא קיימת". */
export async function getRequestDetail(db: Db, id: string, viewerId: string): Promise<RequestDetail> {
  const manages = isManagerOf(sql`${request.departmentId}`, viewerId);
  const [row] = await db
    .select({
      ...summaryColumns,
      decidedAt: request.decidedAt,
      decisionNote: request.decisionNote,
      decidedByName: sql<string | null>`(select name from user where id = ${request.decidedBy})`,
      manages: sql<number>`${manages}`,
    })
    .from(request)
    .innerJoin(user, eq(user.id, request.userId))
    .innerJoin(department, eq(department.id, request.departmentId))
    .where(and(eq(request.id, id), or(eq(request.userId, viewerId), manages)));
  if (!row) throw notFound();

  const history = await db
    .select({
      id: auditLog.id,
      action: auditLog.action,
      at: auditLog.createdAt,
      actorName: user.name,
      details: auditLog.details,
    })
    .from(auditLog)
    .innerJoin(user, eq(user.id, auditLog.actorId))
    .where(and(eq(auditLog.entityType, "request"), eq(auditLog.entityId, id)))
    .orderBy(asc(auditLog.createdAt), asc(sql`${auditLog}.rowid`))
    .limit(200);

  const { decidedAt, decisionNote, decidedByName, manages: isManager, ...summary } = row;
  const own = row.userId === viewerId;
  const pending = row.status === "pending";
  return {
    ...toSummary(summary),
    decision:
      decidedAt && decidedByName
        ? { byName: decidedByName, at: decidedAt.toISOString(), note: decisionNote }
        : null,
    history: history.map((h) => ({
      id: h.id,
      action: h.action as HistoryAction,
      actorName: h.actorName,
      at: h.at.toISOString(),
      changes: (h.details?.changes as RequestDetail["history"][number]["changes"]) ?? null,
    })),
    canEdit: own && pending,
    canDecide: !own && pending && Boolean(isManager),
  };
}

/* ---------- כתיבה ----------
 * D1 אינו תומך בטרנזקציות אינטראקטיביות, אבל batch רץ כטרנזקציה אחת.
 * בכל פעולה, רישום ה-audit נכנס רק אם כל התנאים (סטטוס, גרסה, הרשאה) עדיין מתקיימים,
 * והעדכון מותנה בקיום אותו רישום. לכן או ששניהם קורים, או שאף אחד מהם.
 */

const overlapping = (userId: string, input: RequestInput, exceptId = "") => sql`exists (
  select 1 from request o
  where o.user_id = ${userId} and o.type = ${input.type} and o.id <> ${exceptId}
    and o.status in ('pending', 'approved')
    and o.start_date <= ${input.endDate} and o.end_date >= ${input.startDate})`;

async function findOverlap(db: Db, userId: string, input: RequestInput, exceptId = "") {
  const [row] = await db
    .select({ id: request.id })
    .from(request)
    .where(
      and(
        eq(request.userId, userId),
        eq(request.type, input.type),
        sql`${request.id} <> ${exceptId}`,
        sql`${request.status} in ('pending', 'approved')`,
        lte(request.startDate, input.endDate),
        gte(request.endDate, input.startDate),
      ),
    )
    .limit(1);
  return row?.id;
}

const duplicate = (requestId: string) =>
  new AppError(409, "DUPLICATE", "כבר קיימת בקשה פעילה מאותו סוג בתאריכים האלה", { requestId });

export async function createRequest(
  db: Db,
  userId: string,
  { clientKey, ...body }: z.output<typeof createBody>,
): Promise<{ id: string; created: boolean }> {
  const input = checked(body);
  const id = crypto.randomUUID();
  const now = Date.now();
  const [inserted] = await writeBatch(db, [
    sql`
      insert into request (id, user_id, department_id, type, start_date, end_date, from_time, to_time,
        reason, status, version, client_key, created_at, updated_at)
      select ${id}, m.user_id, m.department_id, ${input.type}, ${input.startDate}, ${input.endDate},
        ${input.fromTime}, ${input.toTime}, ${input.reason}, 'pending', 1, ${clientKey}, ${now}, ${now}
      from department_member m
      where m.user_id = ${userId} and not ${overlapping(userId, input)}
      on conflict (user_id, client_key) do nothing`,
    sql`
      insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
      select ${crypto.randomUUID()}, ${userId}, 'request', id, 'created', null, ${now}
      from request where id = ${id}`,
  ]);
  if (inserted) return { id, created: true };

  // שליחה חוזרת של אותו טופס מחזירה את הבקשה שכבר נשמרה
  const [existing] = await db
    .select({ id: request.id })
    .from(request)
    .where(and(eq(request.userId, userId), eq(request.clientKey, clientKey)));
  if (existing) return { id: existing.id, created: false };
  const overlapId = await findOverlap(db, userId, input);
  if (overlapId) throw duplicate(overlapId);
  throw new AppError(409, "NO_DEPARTMENT", "עדיין לא שויכת למחלקה. יש לפנות למנהל המערכת.");
}

export async function editRequest(
  db: Db,
  id: string,
  userId: string,
  { version, ...body }: z.output<typeof editBody>,
): Promise<void> {
  const [current] = await db
    .select()
    .from(request)
    .where(and(eq(request.id, id), eq(request.userId, userId)));
  if (!current) throw notFound();
  if (current.status !== "pending" || current.version !== version) throw conflict();

  const input = checked(body, current.startDate);
  const changes: Record<string, { from: string | null; to: string | null }> = {};
  for (const key of ["type", "startDate", "endDate", "fromTime", "toTime", "reason"] as const) {
    if (current[key] !== input[key]) changes[key] = { from: current[key], to: input[key] };
  }
  if (!Object.keys(changes).length) return;

  const auditId = crypto.randomUUID();
  const now = Date.now();
  const [audited] = await writeBatch(db, [
    sql`
      insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
      select ${auditId}, ${userId}, 'request', r.id, 'edited', ${JSON.stringify({ changes })}, ${now}
      from request r
      where r.id = ${id} and r.user_id = ${userId} and r.status = 'pending' and r.version = ${version}
        and not ${overlapping(userId, input, id)}`,
    sql`
      update request set type = ${input.type}, start_date = ${input.startDate}, end_date = ${input.endDate},
        from_time = ${input.fromTime}, to_time = ${input.toTime}, reason = ${input.reason},
        version = version + 1, updated_at = ${now}
      where id = ${id} and exists (select 1 from audit_log where id = ${auditId})`,
  ]);
  if (!audited) {
    const overlapId = await findOverlap(db, userId, input, id);
    throw overlapId ? duplicate(overlapId) : conflict();
  }
}

export async function cancelRequest(
  db: Db,
  id: string,
  userId: string,
  version: number,
): Promise<void> {
  const auditId = crypto.randomUUID();
  const now = Date.now();
  const [audited] = await writeBatch(db, [
    sql`
      insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
      select ${auditId}, ${userId}, 'request', r.id, 'cancelled', null, ${now}
      from request r
      where r.id = ${id} and r.user_id = ${userId} and r.status = 'pending' and r.version = ${version}`,
    sql`
      update request set status = 'cancelled', version = version + 1, updated_at = ${now}
      where id = ${id} and exists (select 1 from audit_log where id = ${auditId})`,
  ]);
  if (!audited) {
    const detail = await getRequestDetail(db, id, userId);
    throw detail.requester.id === userId ? conflict() : forbidden();
  }
}

export async function decideRequest(
  db: Db,
  id: string,
  managerId: string,
  { decision, note, version }: z.output<typeof decisionBody>,
): Promise<void> {
  const auditId = crypto.randomUUID();
  const now = Date.now();
  const [audited] = await writeBatch(db, [
    sql`
      insert into audit_log (id, actor_id, entity_type, entity_id, action, details, created_at)
      select ${auditId}, ${managerId}, 'request', r.id, ${decision}, ${JSON.stringify({ note: note || null })}, ${now}
      from request r
      where r.id = ${id} and r.status = 'pending' and r.version = ${version}
        and r.user_id <> ${managerId} and ${isManagerOf(sql`r.department_id`, managerId)}`,
    sql`
      update request set status = ${decision}, decided_by = ${managerId}, decided_at = ${now},
        decision_note = ${note || null}, version = version + 1, updated_at = ${now}
      where id = ${id} and exists (select 1 from audit_log where id = ${auditId})`,
  ]);
  if (!audited) {
    // מסביר מדוע נדחה, בלי לחשוף בקשות של מחלקות אחרות
    const detail = await getRequestDetail(db, id, managerId);
    if (detail.requester.id === managerId) {
      throw new AppError(403, "SELF_DECISION", "אי אפשר להחליט בבקשה של עצמך");
    }
    throw conflict();
  }
}
