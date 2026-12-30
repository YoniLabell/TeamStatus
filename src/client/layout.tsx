import { useEffect, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, ScrollRestoration, useLocation } from "react-router";
import { LoadError, Loading, PageTitle } from "./components";
import { CalendarIcon, ClockIcon, HomeIcon, InboxIcon, ListIcon, MoonIcon, OfflineIcon, PersonIcon, SunIcon } from "./icons";
import { useOnline } from "./install";
import { ChangePasswordPage } from "./pages/login";
import { syncPush } from "./push";
import { canViewAll, isAdmin, submitsRequests, useCurrentUser, useMe } from "./session";
import { setTheme, useIsDark } from "./theme";

export function Root() {
  const online = useOnline();
  return (
    <>
      <div role="status">
        {!online && (
          <div className="offline">
            <OfflineIcon size={18} />
            אין חיבור לאינטרנט. שינויים לא יישמרו עד שהחיבור יחזור.
          </div>
        )}
      </div>
      <Outlet />
      <ScrollRestoration />
    </>
  );
}

function ThemeButton() {
  const dark = useIsDark();
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={dark ? "מעבר למצב בהיר" : "מעבר למצב כהה"}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}

export function Shell() {
  const { data: me, error, isPending, refetch } = useMe();
  const location = useLocation();
  const ready = me && !me.mustChangePassword ? me : null;
  const readyId = ready?.id;
  useEffect(() => {
    if (ready) void syncPush(ready);
    // רק בכניסה או בהחלפת משתמש, ולא בכל רענון של הנתונים
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyId]);

  if (isPending) return <Loading />;
  if (me === undefined) return <LoadError error={error} retry={() => void refetch()} />;
  if (me === null) {
    const next = location.pathname + location.search;
    // אחרי יציאה ממסך החשבון מתחילים נקי, גם אם מישהו אחר מתחבר עכשיו באותו מכשיר
    const plain = next === "/" || location.pathname.startsWith("/account");
    return <Navigate to={plain ? "/login" : `/login?next=${encodeURIComponent(next)}`} replace />;
  }
  if (me.mustChangePassword) {
    return (
      <main className="narrow">
        <ChangePasswordPage forced />
      </main>
    );
  }

  const items = [
    ...(submitsRequests(me)
      ? [
          { to: "/", label: "בית", Icon: HomeIcon, end: true },
          { to: "/requests", label: "הבקשות שלי", Icon: ListIcon },
        ]
      : []),
    ...(canViewAll(me)
      ? [
          { to: "/manage", end: true, match: "/manage/members", label: isAdmin(me) ? "ניהול" : "צפייה", Icon: InboxIcon },
          { to: "/manage/requests", label: "היסטוריה", Icon: submitsRequests(me) ? ClockIcon : ListIcon },
          {
            to: "/admin/calendar",
            match: "/admin",
            label: "מערכת",
            Icon: CalendarIcon,
            badge: me.pendingRegistrations,
          },
        ]
      : []),
    { to: "/account", label: "החשבון שלי", Icon: PersonIcon },
  ];
  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        דילוג לתוכן
      </a>
      <header className="app-header">
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" width="28" height="28" />
          נוכחות צוות
        </Link>
        <ThemeButton />
      </header>
      <nav className="app-nav" aria-label="ניווט ראשי">
        {items.map(({ to, label, Icon, end, match, badge }: NavItem) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              isActive || (match && location.pathname.startsWith(match)) ? "active" : ""
            }
          >
            <Icon size={22} />
            <span>
              {label}
              {badge ? (
                <span className="badge">
                  {badge}
                  <span className="visually-hidden"> ממתינים לאישור</span>
                </span>
              ) : null}
            </span>
          </NavLink>
        ))}
      </nav>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}

interface NavItem {
  to: string;
  label: string;
  Icon: typeof HomeIcon;
  end?: boolean;
  match?: string;
  badge?: number;
}

/** מי שאינו מגיש בקשות מופנה ממסכי ההגשה למסכי הצפייה */
export function SubmitterOnly({ otherwise, children }: { otherwise: string; children: ReactNode }) {
  return submitsRequests(useCurrentUser()) ? children : <Navigate to={otherwise} replace />;
}

/** נוחות בלבד. ההרשאה עצמה נאכפת בשרת בכל קריאה. */
export function RequireViewer() {
  const me = useCurrentUser();
  if (canViewAll(me)) return <Outlet />;
  return (
    <>
      <PageTitle>אין הרשאה</PageTitle>
      <div className="state">
        <p>המסך הזה זמין רק למנהלי מערכת ולמפקחים.</p>
        <Link to="/" className="button">
          לדף הבית
        </Link>
      </div>
    </>
  );
}

export function UnexpectedError() {
  return (
    <main className="narrow">
      <div className="state" role="alert">
        <h1>משהו השתבש</h1>
        <p>המסך לא נטען כראוי. רענון בדרך כלל פותר את זה.</p>
        <button type="button" className="button" onClick={() => window.location.reload()}>
          רענון
        </button>
      </div>
    </main>
  );
}
