import { useMutation, useQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import { Link, NavLink } from "react-router";
import type { AdminDepartment, AdminUser, AdminUserPage } from "../../shared/api-types";
import { LIMITS, ROLE_LABELS, ROLES, type Role } from "../../shared/constants";
import { isValidUsername, normalizeUsername, USERNAME_HINT, usernameError } from "../../shared/username";
import { api, fieldErrors, toQuery } from "../api";
import {
  Dialog,
  Empty,
  Field,
  FormError,
  LoadError,
  Loading,
  PageTitle,
  SubmitButton,
  useFocusFirstError,
  useToast,
} from "../components";
import { PlusIcon } from "../icons";
import { isAdmin, queryClient, useCurrentUser } from "../session";

export function AdminTabs() {
  const { pendingRegistrations } = useCurrentUser();
  return (
    <nav className="tabs" aria-label="מסכי מערכת">
      <NavLink to="/admin/calendar">לוח שנה</NavLink>
      <NavLink to="/admin/users">
        <span>
          משתמשים{pendingRegistrations > 0 && <span className="badge">{pendingRegistrations}</span>}
        </span>
      </NavLink>
      <NavLink to="/admin/departments">מחלקות</NavLink>
    </nav>
  );
}

export const useDepartments = () =>
  useQuery({
    queryKey: ["admin", "departments"],
    queryFn: () => api<{ items: AdminDepartment[] }>("/admin/departments"),
  });

/** שינוי בשיוכים משפיע גם על המסכים האחרים */
const refreshAll = () => queryClient.invalidateQueries();

interface Credentials {
  name: string;
  username: string;
  password: string;
}

function CredentialsDialog({ credentials, onClose }: { credentials: Credentials; onClose: () => void }) {
  const toast = useToast();
  return (
    <Dialog title="סיסמה זמנית" onClose={onClose}>
      <p>
        הסיסמה של {credentials.name} מוצגת פעם אחת בלבד. מסרו אותה באופן אישי. בכניסה הראשונה תידרש בחירת סיסמה חדשה.
      </p>
      <dl className="details">
        <div>
          <dt>שם משתמש</dt>
          <dd>
            <bdi>{credentials.username}</bdi>
          </dd>
        </div>
        <div>
          <dt>סיסמה</dt>
          <dd>
            <code dir="ltr">{credentials.password}</code>
          </dd>
        </div>
      </dl>
      <div className="button-pair">
        <button
          type="button"
          className="button"
          onClick={() =>
            navigator.clipboard.writeText(credentials.password).then(
              () => toast("הסיסמה הועתקה"),
              () => toast("ההעתקה נכשלה. אפשר לסמן ולהעתיק ידנית.", "error"),
            )
          }
        >
          העתקת הסיסמה
        </button>
        <button type="button" className="button secondary" onClick={onClose}>
          סגירה
        </button>
      </div>
    </Dialog>
  );
}

function UserDialog({
  user,
  departments,
  onClose,
  onCredentials,
}: {
  user: AdminUser | null;
  departments: AdminDepartment[];
  onClose: () => void;
  onCredentials: (credentials: Credentials) => void;
}) {
  const me = useCurrentUser();
  const toast = useToast();
  const self = user?.id === me.id;
  const approving = user?.awaitingApproval ?? false;
  const [name, setName] = useState(user?.name ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "employee");
  const [departmentId, setDepartmentId] = useState(user?.department?.id ?? "");
  const [active, setActive] = useState(approving || (user?.active ?? true));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstError(errors);

  const save = useMutation({
    mutationFn: async () => {
      const body = { name, username, role, departmentId: departmentId || null };
      if (user) {
        await api(`/admin/users/${user.id}`, { method: "PUT", body: { ...body, active } });
        return null;
      }
      return api<{ user: AdminUser; temporaryPassword: string }>("/admin/users", {
        method: "POST",
        body,
      });
    },
    onSuccess: (created) => {
      void refreshAll();
      if (created) onCredentials({ ...created.user, password: created.temporaryPassword });
      else {
        toast(approving ? "ההרשמה אושרה. עכשיו אפשר להיכנס לאתר." : "המשתמש עודכן");
        onClose();
      }
    },
    onError: (error) => setErrors(fieldErrors(error)),
  });
  const reset = useMutation({
    mutationFn: () =>
      api<{ temporaryPassword: string }>(`/admin/users/${user!.id}/reset-password`, { method: "POST" }),
    onSuccess: ({ temporaryPassword }) => {
      void refreshAll();
      onCredentials({ name: user!.name, username: user!.username, password: temporaryPassword });
    },
  });
  const reject = useMutation({
    mutationFn: () => api(`/admin/users/${user!.id}/reject-registration`, { method: "POST" }),
    onSuccess: () => {
      void refreshAll();
      toast("ההרשמה נדחתה והפרטים נמחקו");
      onClose();
    },
  });
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => api(`/admin/users/${user!.id}`, { method: "DELETE" }),
    onSuccess: () => {
      void refreshAll();
      toast("המשתמש נמחק");
      onClose();
    },
  });
  const busy = save.isPending || reset.isPending || reject.isPending || remove.isPending;

  if (confirming && user) {
    const back = () => {
      if (busy) return;
      remove.reset();
      setConfirming(false);
    };
    return (
      <Dialog key="delete" title={`למחוק את ${user.name}?`} onClose={back}>
        <p>
          החשבון ינותק מיד ולא יהיה אפשר להיכנס איתו. בקשות ממתינות יבוטלו, ובקשות קודמות יישארו בהיסטוריה. אי אפשר לשחזר
          משתמש שנמחק.
        </p>
        <FormError error={remove.error} />
        <div className="button-pair">
          <SubmitButton type="button" className="reject" pending={remove.isPending} onClick={() => remove.mutate()}>
            מחיקת המשתמש
          </SubmitButton>
          <button type="button" className="button secondary" onClick={back} disabled={busy}>
            חזרה
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog key="edit" title={approving ? "אישור הרשמה" : user ? "עריכת משתמש" : "משתמש חדש"} onClose={() => !busy && onClose()}>
      <form
        ref={formRef}
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          const found: Record<string, string> = {};
          if (name.trim().length < 2) found.name = "יש להזין שם";
          if (normalizeUsername(username) !== user?.username && !isValidUsername(username))
            found.username = usernameError;
          if (role === "employee" && !departmentId) found.departmentId = "יש לשייך עובד למחלקה";
          setErrors(found);
          if (!Object.keys(found).length) save.mutate();
        }}
      >
        <Field label="שם" error={errors.name}>
          {(props) => (
            <input {...props} value={name} maxLength={LIMITS.nameMax} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field label="שם משתמש" error={errors.username} hint={USERNAME_HINT}>
          {(props) => (
            <input
              {...props}
              dir="ltr"
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={254}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="תפקיד"
          error={errors.role}
          hint={
            role === "admin"
              ? "מאשר/ת בקשות בכל המחלקות ומנהל/ת משתמשים"
              : role === "supervisor"
                ? "רואה את כל הבקשות, הסיבות והמשתמשים, בלי לאשר או לשנות"
                : undefined
          }
        >
          {(props) => (
            <select {...props} value={role} disabled={self} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={role === "employee" ? "מחלקה" : "מחלקה (לא חובה)"}
          error={errors.departmentId}
          hint={
            role === "admin"
              ? "מנהל/ת מערכת לא מגיש/ה בקשות. השיוך קובע רק את ההופעה ברשימות המחלקה ובלוח השנה"
              : user && !approving
                ? "במעבר מחלקה, בקשות ממתינות עוברות למחלקה החדשה"
                : "המחלקה שאליה המשתמש מגיש בקשות"
          }
        >
          {(props) => (
            <select {...props} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">ללא</option>
              {departments
                .filter((d) => d.active || d.id === departmentId)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
            </select>
          )}
        </Field>
        {user && !self && !approving && (
          <label className="checkbox">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span>
              משתמש פעיל
              <span className="hint">השבתה מנתקת אותו מיד מכל המכשירים</span>
            </span>
          </label>
        )}
        <FormError error={save.error ?? reset.error ?? reject.error} />
        <div className="button-pair">
          <SubmitButton type="submit" pending={save.isPending} disabled={busy}>
            {approving ? "אישור" : user ? "שמירה" : "יצירת משתמש"}
          </SubmitButton>
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>
            סגירה
          </button>
        </div>
        {approving && (
          <button
            type="button"
            className="button danger-outline"
            onClick={() => reject.mutate()}
            disabled={busy}
          >
            דחיית ההרשמה ומחיקת הפרטים
          </button>
        )}
        {user && !self && !approving && (
          <>
            <button type="button" className="button text" onClick={() => reset.mutate()} disabled={busy}>
              הנפקת סיסמה זמנית חדשה
            </button>
            <button type="button" className="button danger-outline" onClick={() => setConfirming(true)} disabled={busy}>
              מחיקת המשתמש
            </button>
          </>
        )}
      </form>
    </Dialog>
  );
}

export function UsersPage() {
  const canEdit = isAdmin(useCurrentUser());
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const q = useDeferredValue(search.trim());
  const users = useQuery({
    queryKey: ["admin", "users", q, page],
    queryFn: () => api<AdminUserPage>(`/admin/users${toQuery({ q, page: String(page) })}`),
    placeholderData: (previous) => previous,
  });
  const departments = useDepartments();
  const [editing, setEditing] = useState<AdminUser | "new" | null>(null);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const noDepartments = departments.data?.items.length === 0;
  return (
    <>
      <PageTitle
        action={
          canEdit && (
            <button
              type="button"
              className="button compact"
              onClick={() => setEditing("new")}
              disabled={!departments.data}
            >
              <PlusIcon size={18} />
              משתמש חדש
            </button>
          )
        }
      >
        משתמשים
      </PageTitle>
      <AdminTabs />
      {canEdit && noDepartments && <p className="notice">כדי שעובדים יוכלו להירשם למחלקה, יש ליצור אותה קודם במסך המחלקות.</p>}
      <Field label="חיפוש לפי שם או שם משתמש">
        {(props) => (
          <input
            {...props}
            type="search"
            maxLength={40}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        )}
      </Field>
      {users.isPending ? (
        <Loading />
      ) : !users.data ? (
        <LoadError error={users.error} retry={() => void users.refetch()} />
      ) : users.data.items.length ? (
        <ul className="stack">
          {users.data.items.map((u) => (
            <li key={u.id} className="card user-card">
              <div>
                <strong>{u.name}</strong>
                <span className="muted">
                  <bdi>{u.username}</bdi>
                </span>
                <span className="tags">
                  <span className="tag">{ROLE_LABELS[u.role]}</span>
                  {u.awaitingApproval && <span className="tag tag-waiting">ממתין/ה לאישור</span>}
                  {!u.active && !u.awaitingApproval && <span className="tag tag-off">מושבת/ת</span>}
                  {u.active && u.mustChangePassword && <span className="tag">טרם נבחרה סיסמה</span>}
                </span>
                <span className="muted">מחלקה: {u.department?.name ?? "ללא"}</span>
                {!u.awaitingApproval && (
                  <Link to={`/manage/members/${u.id}`} aria-label={`היסטוריית בקשות: ${u.name}`}>
                    היסטוריית בקשות
                  </Link>
                )}
              </div>
              {canEdit && (
                <button
                  type="button"
                  className={`button compact ${u.awaitingApproval ? "" : "secondary"}`}
                  onClick={() => setEditing(u)}
                  disabled={!departments.data}
                  aria-label={`${u.awaitingApproval ? "אישור הרשמה" : "עריכה"}: ${u.name}`}
                >
                  {u.awaitingApproval ? "לאישור" : "עריכה"}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>לא נמצאו משתמשים.</Empty>
      )}
      {users.data && (page > 1 || users.data.hasMore) && (
        <div className="button-pair">
          <button type="button" className="button secondary" onClick={() => setPage(page - 1)} disabled={page === 1}>
            הקודם
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => setPage(page + 1)}
            disabled={!users.data.hasMore}
          >
            הבא
          </button>
        </div>
      )}
      {editing && departments.data && !credentials && (
        <UserDialog
          user={editing === "new" ? null : editing}
          departments={departments.data.items}
          onClose={() => setEditing(null)}
          onCredentials={setCredentials}
        />
      )}
      {credentials && (
        <CredentialsDialog
          credentials={credentials}
          onClose={() => {
            setCredentials(null);
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

function DepartmentDialog({ department, onClose }: { department: AdminDepartment | null; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(department?.name ?? "");
  const [active, setActive] = useState(department?.active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () =>
      department
        ? api(`/admin/departments/${department.id}`, {
            method: "PUT",
            body: { name, active },
          })
        : api("/admin/departments", { method: "POST", body: { name } }),
    onSuccess: () => {
      void refreshAll();
      toast(department ? "המחלקה עודכנה" : "המחלקה נוצרה");
      onClose();
    },
    onError: (error) => setErrors(fieldErrors(error)),
  });
  return (
    <Dialog title={department ? "עריכת מחלקה" : "מחלקה חדשה"} onClose={() => !save.isPending && onClose()}>
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (save.isPending) return;
          const found: Record<string, string> = name.trim().length < 2 ? { name: "יש להזין שם" } : {};
          setErrors(found);
          if (!Object.keys(found).length) save.mutate();
        }}
      >
        <Field label="שם המחלקה" error={errors.name}>
          {(props) => (
            <input {...props} value={name} maxLength={LIMITS.nameMax} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        {department && (
          <label className="checkbox">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span>
              מחלקה פעילה
              <span className="hint">אפשר להשבית רק מחלקה שאין בה משתמשים</span>
            </span>
          </label>
        )}
        <FormError error={save.error} />
        <div className="button-pair">
          <SubmitButton type="submit" pending={save.isPending}>
            {department ? "שמירה" : "יצירת מחלקה"}
          </SubmitButton>
          <button type="button" className="button secondary" onClick={onClose} disabled={save.isPending}>
            סגירה
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function DepartmentsPage() {
  const canEdit = isAdmin(useCurrentUser());
  const departments = useDepartments();
  const [editing, setEditing] = useState<AdminDepartment | "new" | null>(null);
  return (
    <>
      <PageTitle
        action={
          canEdit && (
            <button type="button" className="button compact" onClick={() => setEditing("new")}>
              <PlusIcon size={18} />
              מחלקה חדשה
            </button>
          )
        }
      >
        מחלקות
      </PageTitle>
      <AdminTabs />
      {departments.isPending ? (
        <Loading />
      ) : departments.isError ? (
        <LoadError error={departments.error} retry={() => void departments.refetch()} />
      ) : departments.data.items.length ? (
        <ul className="stack">
          {departments.data.items.map((d) => (
            <li key={d.id} className="card user-card">
              <div>
                <strong>{d.name}</strong>
                <span className="muted">
                  {d.memberCount === 1 ? "משתמש אחד" : `${d.memberCount} משתמשים`}
                  {!d.active && " · לא פעילה"}
                </span>
              </div>
              {canEdit && (
                <button
                  type="button"
                  className="button secondary compact"
                  onClick={() => setEditing(d)}
                  aria-label={`עריכה: ${d.name}`}
                >
                  עריכה
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>עוד אין מחלקות.{canEdit && " כדאי להתחיל ביצירת מחלקה, ואז להוסיף אליה משתמשים."}</Empty>
      )}
      {editing && <DepartmentDialog department={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
