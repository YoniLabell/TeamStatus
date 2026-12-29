import type { RequestStatus, RequestType, Role } from "./constants";

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string>; requestId?: string };
}

export interface Me {
  id: string;
  name: string;
  username: string;
  role: Role;
  mustChangePassword: boolean;
  department: { id: string; name: string } | null;
  /** מחלקות שמונה להן במפורש. מנהל מערכת מנהל את כולן גם בלי מינוי. */
  managedDepartments: { id: string; name: string }[];
  /** האם יש מישהו אחר שיכול להחליט בבקשות של המשתמש */
  hasApprover: boolean;
  /** הרשמות שממתינות לאישור. למנהל מערכת בלבד, אחרת 0 */
  pendingRegistrations: number;
  today: string;
}

export interface RequestSummary {
  id: string;
  requester: { id: string; name: string };
  department: { id: string; name: string };
  type: RequestType;
  startDate: string;
  endDate: string;
  fromTime: string | null;
  toTime: string | null;
  reason: string;
  status: RequestStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type HistoryAction =
  | "created"
  | "edited"
  | "cancelled"
  | "approved"
  | "rejected"
  | "transferred";

export interface HistoryEntry {
  id: string;
  action: HistoryAction;
  actorName: string;
  at: string;
  changes: Record<string, { from: string | null; to: string | null }> | null;
}

export interface RequestDetail extends RequestSummary {
  decision: { byName: string; at: string; note: string | null } | null;
  history: HistoryEntry[];
  canEdit: boolean;
  canDecide: boolean;
}

export interface RequestPage {
  items: RequestSummary[];
  nextCursor: string | null;
}

export interface ManagerDashboard {
  today: string;
  pendingTotal: number;
  pending: RequestSummary[];
  todayCounts: { status: "pending" | "approved"; type: RequestType; count: number }[];
  todayItems: RequestSummary[];
}

export interface Member {
  id: string;
  name: string;
  username: string;
  active: boolean;
  role: Role;
  department: { id: string; name: string };
  pendingCount: number;
}

export interface AdminUser {
  id: string;
  name: string;
  username: string;
  role: Role;
  active: boolean;
  /** נרשם בעצמו וממתין לאישור מנהל המערכת */
  awaitingApproval: boolean;
  mustChangePassword: boolean;
  department: { id: string; name: string } | null;
  managedDepartments: { id: string; name: string }[];
}

export interface AdminUserPage {
  items: AdminUser[];
  page: number;
  hasMore: boolean;
}

export interface AdminDepartment {
  id: string;
  name: string;
  active: boolean;
  memberCount: number;
  managers: { id: string; name: string; active: boolean }[];
}

/** שורה בלוח השנה. בלי סיבת הבקשה, שמוצגת רק במסך הבקשה עצמה. */
export interface CalendarEntry {
  id: string;
  requester: { id: string; name: string };
  departmentName: string;
  type: RequestType;
  startDate: string;
  endDate: string;
  fromTime: string | null;
  toTime: string | null;
  status: "pending" | "approved";
}

export interface AdminCalendar {
  month: string;
  today: string;
  entries: CalendarEntry[];
  /** המשתמשים הפעילים ששייכים למחלקה */
  members: { id: string; name: string }[];
}

export interface MemberProfile {
  id: string;
  name: string;
  active: boolean;
  department: { id: string; name: string } | null;
}

export interface YearSummary {
  year: number;
  /** ימים קלנדריים שחלו בתוך השנה. בקשות לשעות תורמות 0. */
  rows: { type: RequestType; status: RequestStatus; count: number; days: number }[];
}
