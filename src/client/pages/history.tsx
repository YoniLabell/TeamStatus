import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import type { MemberProfile, YearSummary } from "../../shared/api-types";
import { REQUEST_STATUSES, REQUEST_TYPES, TYPE_LABELS } from "../../shared/constants";
import { api } from "../api";
import { LoadError, Loading, PageTitle, StatusBadge } from "../components";
import { BackIcon, ForwardIcon } from "../icons";
import { useCurrentUser } from "../session";
import { FilteredRequests } from "./requests";

const DAY_TYPES = ["absence", "sick", "vacation"];

/** סיכום שנתי: כמה בקשות בכל סטטוס, ומה אושר מכל סוג */
export function YearSummaryCard({ endpoint }: { endpoint: string }) {
  const { today } = useCurrentUser();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const query = useQuery({
    queryKey: ["requests", "summary", endpoint, year],
    queryFn: () => api<YearSummary>(`${endpoint}?year=${year}`),
  });
  const rows = query.data?.rows ?? [];
  const byStatus = REQUEST_STATUSES.map((status) => ({
    status,
    count: rows.filter((r) => r.status === status).reduce((sum, r) => sum + r.count, 0),
  }));
  const approved = REQUEST_TYPES.flatMap((type) => rows.filter((r) => r.type === type && r.status === "approved"));
  return (
    <section className="card year-summary">
      <div className="month-nav">
        <button type="button" className="icon-button" aria-label="השנה הקודמת" onClick={() => setYear(year - 1)}>
          <BackIcon />
        </button>
        <h2 aria-live="polite">סיכום {year}</h2>
        <button type="button" className="icon-button" aria-label="השנה הבאה" onClick={() => setYear(year + 1)}>
          <ForwardIcon />
        </button>
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <LoadError error={query.error} retry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <p className="muted center">אין בקשות בשנה הזו.</p>
      ) : (
        <>
          <ul className="summary-counts">
            {byStatus.map(({ status, count }) => (
              <li key={status}>
                <strong>{count}</strong>
                <StatusBadge status={status} />
              </li>
            ))}
          </ul>
          {approved.length > 0 && (
            <dl className="details">
              {approved.map((r) => (
                <div key={r.type}>
                  <dt>{TYPE_LABELS[r.type]}</dt>
                  <dd>
                    {r.count === 1 ? "בקשה אחת אושרה" : `${r.count} בקשות אושרו`}
                    {DAY_TYPES.includes(r.type) && r.days > 0 && `, ${r.days === 1 ? "יום אחד" : `${r.days} ימים`}`}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <p className="hint">הימים נספרים לפי לוח השנה, כולל סופי שבוע. היעדרות לשעות אינה נספרת כיום.</p>
        </>
      )}
    </section>
  );
}

export function MemberHistoryPage() {
  const { id = "" } = useParams();
  const member = useQuery({
    queryKey: ["members", id],
    queryFn: () => api<MemberProfile>(`/manager/members/${id}`),
  });
  if (member.isPending) return <Loading />;
  if (!member.data)
    return (
      <>
        <PageTitle back="/manage/members">היסטוריית בקשות</PageTitle>
        <LoadError error={member.error} retry={() => void member.refetch()} />
      </>
    );
  const { name, department, active } = member.data;
  return (
    <>
      <PageTitle back="/manage/members">{`היסטוריית בקשות: ${name}`}</PageTitle>
      <p className="muted">
        {department?.name ?? "ללא מחלקה"}
        {!active && " · מושבת/ת"}
      </p>
      <YearSummaryCard endpoint={`/manager/members/${id}/summary`} />
      <FilteredRequests endpoint="/manager/requests" userId={id} empty="עוד לא הוגשו בקשות." />
    </>
  );
}
