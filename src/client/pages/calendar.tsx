import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import type { AdminCalendar, CalendarEntry } from "../../shared/api-types";
import { TYPE_LABELS } from "../../shared/constants";
import {
  addMonths,
  formatDateRange,
  formatLongDate,
  formatMonth,
  isValidDate,
  isValidMonth,
  monthDays,
  weekday,
} from "../../shared/dates";
import { describeTimes } from "../../shared/request-rules";
import { api, toQuery } from "../api";
import { Field, LoadError, Loading, PageTitle, StatusBadge } from "../components";
import { BackIcon, CheckIcon, ClockIcon, ForwardIcon } from "../icons";
import { useCurrentUser } from "../session";
import { AdminTabs, useDepartments } from "./admin";

const WEEKDAYS = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];

function describeDay(day: string, approved: number, pending: number) {
  const parts = [approved && `${approved} אושרו`, pending && `${pending} ממתינות לאישור`].filter(Boolean);
  return `${formatLongDate(day)}: ${parts.join(", ") || "אין בקשות"}`;
}

function DayDetails({ day, entries, members }: { day: string; entries: CalendarEntry[]; members: AdminCalendar["members"] }) {
  const reported = new Set(entries.map((e) => e.requester.id));
  const rest = members.filter((m) => !reported.has(m.id));
  return (
    <section aria-labelledby="day-title">
      <h2 id="day-title">{formatLongDate(day)}</h2>
      {entries.length ? (
        <ul className="stack">
          {entries.map((e) => {
            const times = describeTimes(e);
            return (
              <li key={e.id} className="card day-entry">
                <div>
                  <strong>{e.requester.name}</strong>
                  <span>
                    {TYPE_LABELS[e.type]}
                    {times && `, ${times}`}
                  </span>
                  <span className="muted">
                    {e.departmentName}
                    {e.startDate !== e.endDate && ` · ${formatDateRange(e.startDate, e.endDate)}`}
                  </span>
                </div>
                <StatusBadge status={e.status} />
                {e.canOpen && (
                  <Link to={`/requests/${e.id}`} aria-label={`פרטי הבקשה של ${e.requester.name}`}>
                    לפרטים
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">אין בקשות מאושרות או ממתינות ביום הזה.</p>
      )}
      {rest.length > 0 && (
        <details className="card day-rest">
          <summary>בלי בקשה ביום הזה: {rest.length}</summary>
          <p>{rest.map((m) => m.name).join(", ")}</p>
        </details>
      )}
    </section>
  );
}

export function CalendarPage() {
  const { today } = useCurrentUser();
  const [params, setParams] = useSearchParams();
  const requested = params.get("month") ?? "";
  const month = isValidMonth(requested) ? requested : today.slice(0, 7);
  const departmentId = params.get("department") ?? "";
  const departments = useDepartments();
  const query = useQuery({
    queryKey: ["admin", "calendar", month, departmentId],
    queryFn: () => api<AdminCalendar>(`/admin/calendar${toQuery({ month, departmentId })}`),
  });

  // היום שנבחר נשמר בכתובת, כדי שחזרה מפרטי בקשה תחזיר לאותו יום
  const chosen = params.get("day") ?? "";
  const selected =
    isValidDate(chosen) && chosen.startsWith(month) ? chosen : today.startsWith(month) ? today : `${month}-01`;
  const update = (changes: Record<string, string>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true, preventScrollReset: true },
    );

  const days = monthDays(month);
  const onDay = (day: string) => (query.data?.entries ?? []).filter((e) => e.startDate <= day && e.endDate >= day);
  return (
    <>
      <PageTitle>לוח שנה</PageTitle>
      <AdminTabs />
      {(departments.data?.items.length ?? 0) > 1 && (
        <Field label="מחלקה">
          {(props) => (
            <select {...props} value={departmentId} onChange={(e) => update({ department: e.target.value })}>
              <option value="">כל המחלקות</option>
              {departments.data!.items.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <div className="month-nav">
        <button
          type="button"
          className="icon-button"
          aria-label="החודש הקודם"
          onClick={() => update({ month: addMonths(month, -1), day: "" })}
        >
          <BackIcon />
        </button>
        <h2 aria-live="polite">{formatMonth(month)}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="החודש הבא"
          onClick={() => update({ month: addMonths(month, 1), day: "" })}
        >
          <ForwardIcon />
        </button>
        {selected !== today && (
          <button type="button" className="button secondary compact" onClick={() => update({ month: "", day: "" })}>
            היום
          </button>
        )}
      </div>
      {query.isPending ? (
        <Loading />
      ) : !query.data ? (
        <LoadError error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          <div className="calendar">
            {WEEKDAYS.map((name) => (
              <span key={name} className="calendar-weekday" aria-hidden="true">
                {name}
              </span>
            ))}
            {days.map((day, index) => {
              const entries = onDay(day);
              const approved = entries.filter((e) => e.status === "approved").length;
              const pending = entries.length - approved;
              return (
                <button
                  key={day}
                  type="button"
                  className={`calendar-day${day === today ? " today" : ""}`}
                  style={index === 0 ? { gridColumnStart: weekday(day) + 1 } : undefined}
                  aria-pressed={day === selected}
                  aria-current={day === today ? "date" : undefined}
                  onClick={() => update({ day })}
                >
                  <span className="visually-hidden">{describeDay(day, approved, pending)}</span>
                  <span className="calendar-number" aria-hidden="true">{index + 1}</span>
                  {approved > 0 && (
                    <span className="calendar-count status-approved" aria-hidden="true">
                      <CheckIcon size={13} />
                      {approved}
                    </span>
                  )}
                  {pending > 0 && (
                    <span className="calendar-count status-pending" aria-hidden="true">
                      <ClockIcon size={13} />
                      {pending}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="tags">
            <StatusBadge status="approved" />
            <StatusBadge status="pending" />
          </p>
          <DayDetails day={selected} entries={onDay(selected)} members={query.data.members} />
        </>
      )}
    </>
  );
}
