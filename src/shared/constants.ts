export const ROLES = ["employee", "admin"] as const;
export type Role = (typeof ROLES)[number];
/** "manager" הוא תפקיד שבוטל. הוא נשאר ערך חוקי במסד בלבד, ונחשב לעובד רגיל. */
export const STORED_ROLES = ["employee", "manager", "admin"] as const;
export const toRole = (stored: string | null | undefined): Role => (stored === "admin" ? "admin" : "employee");

export const REQUEST_TYPES = ["late", "absence", "sick", "vacation", "early_leave"] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

export const REQUEST_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  employee: "עובד/ת",
  admin: "מנהל/ת מערכת",
};

export const TYPE_LABELS: Record<RequestType, string> = {
  late: "איחור",
  absence: "היעדרות",
  sick: "מחלה",
  vacation: "חופשה",
  early_leave: "יציאה מוקדמת",
};

export const STATUS_LABELS: Record<RequestStatus, string> = {
  pending: "ממתין לאישור",
  approved: "אושר",
  rejected: "נדחה",
  cancelled: "בוטל",
};

export const LIMITS = {
  reasonMin: 2,
  reasonMax: 300,
  noteMax: 500,
  nameMax: 80,
  passwordMin: 10,
  passwordMax: 128,
  /** כמה ימים אחורה אפשר לדווח בדיעבד על איחור, היעדרות או מחלה */
  daysBack: 30,
  daysAhead: 365,
  maxRangeDays: 90,
  pageSize: 20,
} as const;
