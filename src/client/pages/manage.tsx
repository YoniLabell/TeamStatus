import { useQuery } from "@tanstack/react-query";
import { Link, NavLink, useSearchParams } from "react-router";
import type { ManagerDashboard, Member, RequestSummary } from "../../shared/api-types";
import { TYPE_LABELS } from "../../shared/constants";
import { formatDate } from "../../shared/dates";
import { api } from "../api";
import { Empty, Field, LoadError, Loading, PageTitle, RequestCard, StatusBadge } from "../components";
import { ForwardIcon, RefreshIcon } from "../icons";
import { isAdmin, useCurrentUser } from "../session";
import { YearSummaryCard } from "./history";
import { FilteredRequests } from "./requests";

function ManageTabs() {
  return (
    <nav className="tabs" aria-label="מסכי ניהול">
      <NavLink to="/manage" end>
        {isAdmin(useCurrentUser()) ? "לטיפול" : "ממתינות"}
      </NavLink>
      <NavLink to="/manage/requests">היסטוריה</NavLink>
      <NavLink to="/manage/members">אנשי הצוות</NavLink>
    </nav>
  );
}

function TodayGroup({ data, status }: { data: ManagerDashboard; status: "approved" | "pending" }) {
  const counts = data.todayCounts.filter((c) => c.status === status);
  const items = data.todayItems.filter((r: RequestSummary) => r.status === status);
  const total = counts.reduce((sum, c) => sum + c.count, 0);
  return (
    <div className="card today-group">
      <h3>
        <StatusBadge status={status} />
        <span>{total === 0 ? "אין" : total === 1 ? "בקשה אחת" : `${total} בקשות`}</span>
      </h3>
      {total > 0 && (
        <p className="muted">{counts.map((c) => `${TYPE_LABELS[c.type]}: ${c.count}`).join(" · ")}</p>
      )}
      <ul className="plain">
        {items.map((r) => (
          <li key={r.id}>
            <Link to={`/requests/${r.id}`}>
              {r.requester.name}, {TYPE_LABELS[r.type]}
            </Link>
          </li>
        ))}
      </ul>
      {total > items.length && <Link to={`/manage/requests?from=${data.today}&to=${data.today}`}>לכל הבקשות להיום</Link>}
    </div>
  );
}

export function DashboardPage() {
  const me = useCurrentUser();
  const query = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api<ManagerDashboard>("/manager/dashboard"),
  });
  const data = query.data;
  return (
    <>
      <PageTitle
        action={
          <button
            type="button"
            className="icon-button"
            aria-label="רענון הנתונים"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshIcon />
          </button>
        }
      >
        {isAdmin(me) ? "ניהול בקשות" : "בקשות הצוות"}
      </PageTitle>
      <ManageTabs />
      {!isAdmin(me) && <p className="muted">צפייה בלבד. את הבקשות מאשר מנהל מערכת.</p>}
      {query.isPending ? (
        <Loading />
      ) : !data ? (
        <LoadError error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError && <LoadError error={query.error} />}
          <section>
            <h2>{isAdmin(me) ? "ממתינות להחלטה שלך" : "ממתינות להחלטה"} ({data.pendingTotal})</h2>
            {data.pending.length ? (
              <ul className="stack">
                {data.pending.map((r) => (
                  <RequestCard key={r.id} request={r} showRequester />
                ))}
              </ul>
            ) : (
              <Empty>אין בקשות שממתינות להחלטה.</Empty>
            )}
            {data.pendingTotal > data.pending.length && (
              <Link to="/manage/requests?status=pending">לכל הבקשות הממתינות</Link>
            )}
          </section>
          <section>
            <h2>היום, {formatDate(data.today)}</h2>
            <p className="muted">לפי מה שהוגש ואושר במערכת. זה אינו רישום של נוכחות בפועל.</p>
            <div className="today-grid">
              <TodayGroup data={data} status="approved" />
              <TodayGroup data={data} status="pending" />
            </div>
          </section>
        </>
      )}
    </>
  );
}

const useMembers = () =>
  useQuery({
    queryKey: ["members"],
    queryFn: () => api<{ items: Member[] }>("/manager/members"),
    staleTime: 60_000,
  });

export function ManagedRequestsPage() {
  const members = useMembers();
  const [params] = useSearchParams();
  const userId = params.get("userId");
  return (
    <>
      <PageTitle>היסטוריית בקשות</PageTitle>
      <ManageTabs />
      {/* הסיכום עוקב אחרי סינון העובד שברשימה */}
      <YearSummaryCard
        endpoint={userId ? `/manager/members/${encodeURIComponent(userId)}/summary` : "/manager/summary"}
      />
      <FilteredRequests
        endpoint="/manager/requests"
        showRequester
        empty="עוד לא הוגשו בקשות."
        userFilter={(value, onChange) => (
          <Field label="עובד/ת">
            {(props) => (
              <select {...props} value={value} onChange={(e) => onChange(e.target.value)}>
                <option value="">הכול</option>
                {members.data?.items.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
      />
    </>
  );
}

export function MembersPage() {
  const query = useMembers();
  return (
    <>
      <PageTitle>אנשי הצוות</PageTitle>
      <ManageTabs />
      <p className="muted">לחיצה על שם מציגה את היסטוריית הבקשות.</p>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <LoadError error={query.error} retry={() => void query.refetch()} />
      ) : query.data.items.length ? (
        <ul className="stack">
          {query.data.items.map((m) => (
            <li key={m.id}>
              <Link to={`/manage/members/${m.id}`} className="card request-card">
                <span className="request-card-main">
                  <span className="request-card-head">
                    <strong>{m.name}</strong>
                    {!m.active && <span className="tag">מושבת/ת</span>}
                  </span>
                  <span className="muted">{m.department.name}</span>
                  <span className="muted">
                    <bdi>{m.username}</bdi>
                  </span>
                  {m.pendingCount > 0 && <span>בקשות ממתינות: {m.pendingCount}</span>}
                </span>
                <ForwardIcon />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>אין עדיין משתמשים.</Empty>
      )}
    </>
  );
}
