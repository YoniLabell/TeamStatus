import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import type { RequestPage } from "../../shared/api-types";
import { REQUEST_STATUSES, REQUEST_TYPES, STATUS_LABELS, TYPE_LABELS } from "../../shared/constants";
import { api, toQuery } from "../api";
import { Empty, Field, LoadError, Loading, PageTitle, RequestCard } from "../components";
import { FilterIcon, ForwardIcon, PlusIcon } from "../icons";
import { isManager, useCurrentUser } from "../session";
import { YearSummaryCard } from "./history";

export function HomePage() {
  const me = useCurrentUser();
  const recent = useQuery({
    queryKey: ["requests", "recent"],
    queryFn: () => api<RequestPage>("/requests?limit=5"),
  });
  return (
    <>
      <PageTitle>{`שלום, ${me.name}`}</PageTitle>
      {me.department ? (
        <Link to="/requests/new" className="button primary-action">
          <PlusIcon size={24} />
          בקשה חדשה
        </Link>
      ) : me.role === "admin" ? null : (
        <p className="notice">עדיין לא שויכת למחלקה, ולכן אי אפשר להגיש בקשות. מנהל המערכת יכול לשייך אותך.</p>
      )}
      {me.department && !me.hasApprover && (
        <p className="notice">
          אין כרגע מנהל אחר שיכול לאשר את הבקשות שלך. אפשר להגיש, אבל הן ימתינו עד שימונה מנהל נוסף.
        </p>
      )}
      {isManager(me) && (
        <Link to="/manage" className="card row-link">
          בקשות הצוות לטיפול <ForwardIcon />
        </Link>
      )}
      <section>
        <div className="section-head">
          <h2>הבקשות האחרונות שלי</h2>
          <Link to="/requests">לכל הבקשות</Link>
        </div>
        {recent.isPending ? (
          <Loading />
        ) : recent.isError ? (
          <LoadError error={recent.error} retry={() => void recent.refetch()} />
        ) : recent.data.items.length ? (
          <ul className="stack">
            {recent.data.items.map((r) => (
              <RequestCard key={r.id} request={r} />
            ))}
          </ul>
        ) : (
          <Empty>עוד לא הגשת בקשות.</Empty>
        )}
      </section>
    </>
  );
}

const FILTERS = ["from", "to", "type", "status", "userId"] as const;

/** רשימה עם סינון ודפדוף. הסינון נשמר בכתובת, כך שחזרה מפרטי בקשה משמרת אותו. */
export function FilteredRequests({
  endpoint,
  showRequester,
  userFilter,
  userId,
  empty,
}: {
  endpoint: string;
  showRequester?: boolean;
  userFilter?: (value: string, onChange: (value: string) => void) => ReactNode;
  /** מציג רק את הבקשות של משתמש אחד, בלי אפשרות לשנות */
  userId?: string;
  empty: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(FILTERS.map((key) => [key, params.get(key) ?? ""])) as Record<
    (typeof FILTERS)[number],
    string
  >;
  const activeCount = FILTERS.filter((key) => filters[key]).length;
  const set = (key: (typeof FILTERS)[number], value: string) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const list = useInfiniteQuery({
    queryKey: ["requests", endpoint, userId, filters],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => api<RequestPage>(endpoint + toQuery({ ...filters, ...(userId ? { userId } : {}), cursor: pageParam })),
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <details className="card filters" open={activeCount > 0 || undefined}>
        <summary>
          <FilterIcon size={18} />
          סינון{activeCount > 0 && ` (${activeCount})`}
        </summary>
        <div className="filter-grid">
          {userFilter?.(filters.userId, (value) => set("userId", value))}
          <Field label="סוג">
            {(props) => (
              <select {...props} value={filters.type} onChange={(e) => set("type", e.target.value)}>
                <option value="">הכול</option>
                {REQUEST_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="סטטוס">
            {(props) => (
              <select {...props} value={filters.status} onChange={(e) => set("status", e.target.value)}>
                <option value="">הכול</option>
                {REQUEST_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="מתאריך">
            {(props) => (
              <input {...props} type="date" value={filters.from} onChange={(e) => set("from", e.target.value)} />
            )}
          </Field>
          <Field label="עד תאריך">
            {(props) => (
              <input {...props} type="date" value={filters.to} onChange={(e) => set("to", e.target.value)} />
            )}
          </Field>
        </div>
        {activeCount > 0 && (
          <button type="button" className="button text" onClick={() => setParams({}, { replace: true })}>
            ניקוי הסינון
          </button>
        )}
      </details>
      {list.isPending ? (
        <Loading />
      ) : list.isError && !items.length ? (
        <LoadError error={list.error} retry={() => void list.refetch()} />
      ) : items.length ? (
        <>
          <ul className="stack">
            {items.map((r) => (
              <RequestCard key={r.id} request={r} showRequester={showRequester} />
            ))}
          </ul>
          {list.isFetchNextPageError && <LoadError error={list.error} />}
          {list.hasNextPage && (
            <button
              type="button"
              className="button secondary"
              onClick={() => void list.fetchNextPage()}
              disabled={list.isFetchingNextPage}
            >
              {list.isFetchingNextPage ? "טוען…" : "הצגת בקשות נוספות"}
            </button>
          )}
        </>
      ) : activeCount ? (
        <Empty>אין בקשות שמתאימות לסינון.</Empty>
      ) : (
        <Empty>{empty}</Empty>
      )}
    </>
  );
}

export function MyRequestsPage() {
  const me = useCurrentUser();
  return (
    <>
      <PageTitle
        action={
          me.department && (
            <Link to="/requests/new" className="button compact">
              <PlusIcon size={18} />
              בקשה חדשה
            </Link>
          )
        }
      >
        הבקשות שלי
      </PageTitle>
      <YearSummaryCard endpoint="/requests/summary" />
      <h2>היסטוריית הבקשות</h2>
      <FilteredRequests endpoint="/requests" empty="עוד לא הגשת בקשות." />
    </>
  );
}
