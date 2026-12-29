import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { REQUEST_STATUSES, REQUEST_TYPES, STORED_ROLES } from "../../shared/constants";

/* כל חותמות הזמן: מילישניות UTC */
const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

/* ---------- הזדהות: המבנה נדרש על ידי Better Auth ---------- */

export const user = sqliteTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
    image: text("image"),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    role: text("role", { enum: STORED_ROLES }).notNull().default("employee"),
    /** משתמש מושבת */
    banned: integer("banned", { mode: "boolean" }).notNull().default(false),
    banReason: text("ban_reason"),
    banExpires: timestamp("ban_expires"),
    mustChangePassword: integer("must_change_password", { mode: "boolean" })
      .notNull()
      .default(true),
  },
  (t) => [
    index("user_name_idx").on(t.name, t.id),
    check("user_role_check", sql`${t.role} in (${inList(STORED_ROLES)})`),
  ],
);

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

/** מכשיר שהופעלו בו התראות. אחד לכל session, ונמחק יחד איתו. */
export const pushSubscription = sqliteTable("push_subscription", {
  sessionId: text("session_id")
    .primaryKey()
    .references(() => session.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at").notNull(),
});

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const rateLimit = sqliteTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
});

/* ---------- מחלקות ושיוכים ---------- */

export const department = sqliteTable("department", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: timestamp("created_at").notNull(),
});

/** כל משתמש שייך למחלקה אחת לכל היותר */
export const departmentMember = sqliteTable(
  "department_member",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id),
    departmentId: text("department_id")
      .notNull()
      .references(() => department.id),
  },
  (t) => [index("department_member_department_idx").on(t.departmentId)],
);

/** לא בשימוש מאז שבוטל תפקיד מנהל המחלקה. הטבלה נשארת כדי לא למחוק נתוני production. */
export const departmentManager = sqliteTable(
  "department_manager",
  {
    departmentId: text("department_id")
      .notNull()
      .references(() => department.id),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
  },
  (t) => [
    primaryKey({ columns: [t.departmentId, t.userId] }),
    index("department_manager_user_idx").on(t.userId),
  ],
);

/* ---------- בקשות ---------- */

export const request = sqliteTable(
  "request",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    departmentId: text("department_id")
      .notNull()
      .references(() => department.id),
    type: text("type", { enum: REQUEST_TYPES }).notNull(),
    /** תאריכים מקומיים, YYYY-MM-DD */
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    fromTime: text("from_time"),
    toTime: text("to_time"),
    reason: text("reason").notNull(),
    status: text("status", { enum: REQUEST_STATUSES }).notNull().default("pending"),
    /** עולה בכל שינוי ומשמש לזיהוי עדכונים מתחרים */
    version: integer("version").notNull().default(1),
    /** מפתח שנוצר בטופס ומונע שליחה כפולה */
    clientKey: text("client_key").notNull(),
    decidedBy: text("decided_by").references(() => user.id),
    decidedAt: timestamp("decided_at"),
    decisionNote: text("decision_note"),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("request_client_key_idx").on(t.userId, t.clientKey),
    index("request_user_date_idx").on(t.userId, t.startDate, t.id),
    index("request_department_date_idx").on(t.departmentId, t.startDate, t.id),
    index("request_department_status_idx").on(t.departmentId, t.status, t.startDate, t.id),
    check("request_type_check", sql`${t.type} in (${inList(REQUEST_TYPES)})`),
    check("request_status_check", sql`${t.status} in (${inList(REQUEST_STATUSES)})`),
    check("request_dates_check", sql`${t.startDate} <= ${t.endDate}`),
    check(
      "request_decision_check",
      sql`(${t.status} in ('approved', 'rejected')) = (${t.decidedBy} is not null and ${t.decidedAt} is not null)`,
    ),
    check(
      "request_no_self_decision_check",
      sql`${t.decidedBy} is null or ${t.decidedBy} <> ${t.userId}`,
    ),
  ],
);

/** יומן בלתי ניתן לשינוי: טריגרים במיגרציה 0001 חוסמים UPDATE ו-DELETE */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id),
    entityType: text("entity_type", { enum: ["request", "user", "department"] }).notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    details: text("details", { mode: "json" }).$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").notNull(),
  },
  (t) => [index("audit_log_entity_idx").on(t.entityType, t.entityId, t.createdAt)],
);
