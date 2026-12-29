import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import type { HistoryAction, HistoryEntry, RequestDetail } from "../../shared/api-types";
import { LIMITS, TYPE_LABELS, type RequestType } from "../../shared/constants";
import { formatDate, formatDateRange, formatTimestamp } from "../../shared/dates";
import { describeTimes } from "../../shared/request-rules";
import { api, ApiError, errorMessage } from "../api";
import {
  Dialog,
  FormError,
  LoadError,
  Loading,
  PageTitle,
  StatusBadge,
  SubmitButton,
  useToast,
} from "../components";
import { queryClient, useCurrentUser } from "../session";

const ACTIONS: Record<HistoryAction, string> = {
  created: "הבקשה הוגשה",
  edited: "הבקשה נערכה",
  cancelled: "הבקשה בוטלה",
  approved: "הבקשה אושרה",
  rejected: "הבקשה נדחתה",
  transferred: "הבקשה עברה למחלקה החדשה של המגיש",
};
const FIELDS: Record<string, string> = {
  type: "סוג",
  startDate: "מתאריך",
  endDate: "עד תאריך",
  fromTime: "משעה",
  toTime: "עד שעה",
  reason: "סיבה",
};
const show = (field: string, value: string | null) =>
  !value
    ? "ללא"
    : field === "type"
      ? TYPE_LABELS[value as RequestType]
      : field.endsWith("Date")
        ? formatDate(value)
        : value;

function History({ entries }: { entries: HistoryEntry[] }) {
  return (
    <section>
      <h2>היסטוריה</h2>
      <ol className="history">
        {entries.map((entry) => (
          <li key={entry.id}>
            <strong>{ACTIONS[entry.action]}</strong>
            <span className="muted">
              {entry.actorName}, {formatTimestamp(entry.at)}
            </span>
            {entry.changes && (
              <ul>
                {Object.entries(entry.changes).map(([field, { from, to }]) => (
                  <li key={field}>
                    {FIELDS[field] ?? field}: <del>{show(field, from)}</del> <ins>{show(field, to)}</ins>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** המצב בשרת השתנה, או שההרשאה הוסרה: הנתונים שעל המסך כבר אינם עדכניים */
const isStale = (error: unknown) => error instanceof ApiError && [403, 404, 409].includes(error.status);

/** פעולה על בקשה. אם המצב השתנה בינתיים, מוצגת הודעה והמסך נטען מחדש. */
function useRequestAction(id: string, path: string, success: string) {
  const toast = useToast();
  return useMutation({
    mutationFn: (body: object) =>
      api<RequestDetail>(`/requests/${id}/${path}`, { method: "POST", body }),
    onSuccess: (detail) => {
      queryClient.setQueryData(["request", id], detail);
      toast(success);
    },
    onError: (error) => {
      if (isStale(error)) {
        toast(errorMessage(error), "error");
        void queryClient.invalidateQueries({ queryKey: ["request", id] });
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["requests"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

function DecisionPanel({ request }: { request: RequestDetail }) {
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const [choice, setChoice] = useState<"approved" | "rejected">("approved");
  const decide = useRequestAction(request.id, "decision", "ההחלטה נשמרה");
  const send = (decision: "approved" | "rejected") => {
    if (decide.isPending) return;
    if (decision === "rejected" && !note.trim()) {
      setNoteError("בדחייה יש לכתוב הערה");
      document.getElementById("decision-note")?.focus();
      return;
    }
    setNoteError("");
    setChoice(decision);
    decide.mutate({ decision, note: note.trim() || null, version: request.version });
  };
  return (
    <section className="card form">
      <h2>החלטה</h2>
      <div className="field">
        <label htmlFor="decision-note">הערה למגיש (חובה בדחייה)</label>
        <textarea
          id="decision-note"
          rows={3}
          maxLength={LIMITS.noteMax}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setNoteError("");
          }}
          aria-invalid={noteError ? true : undefined}
          aria-describedby={noteError ? "decision-note-error" : undefined}
        />
        {noteError && (
          <span id="decision-note-error" className="field-error" role="alert">
            {noteError}
          </span>
        )}
      </div>
      <FormError error={isStale(decide.error) ? null : decide.error} />
      <div className="button-pair">
        <SubmitButton
          type="button"
          className="approve"
          pending={decide.isPending && choice === "approved"}
          disabled={decide.isPending}
          onClick={() => send("approved")}
        >
          אישור
        </SubmitButton>
        <SubmitButton
          type="button"
          className="reject"
          pending={decide.isPending && choice === "rejected"}
          disabled={decide.isPending}
          onClick={() => send("rejected")}
        >
          דחייה
        </SubmitButton>
      </div>
    </section>
  );
}

function OwnerActions({ request }: { request: RequestDetail }) {
  const [confirming, setConfirming] = useState(false);
  const cancel = useRequestAction(request.id, "cancel", "הבקשה בוטלה");
  return (
    <div className="button-pair">
      <Link to={`/requests/${request.id}/edit`} className="button secondary">
        עריכה
      </Link>
      <button type="button" className="button danger-outline" onClick={() => setConfirming(true)}>
        ביטול הבקשה
      </button>
      {confirming && (
        <Dialog title="לבטל את הבקשה?" onClose={() => setConfirming(false)}>
          <p>אי אפשר להחזיר בקשה שבוטלה. אם יהיה צורך, אפשר להגיש חדשה.</p>
          <FormError error={isStale(cancel.error) ? null : cancel.error} />
          <div className="button-pair">
            <SubmitButton
              type="button"
              className="reject"
              pending={cancel.isPending}
              onClick={() =>
                cancel.mutate(
                  { version: request.version },
                  // ההודעה מוצגת מאחורי הדיאלוג, ולכן הוא נסגר
                  { onError: (error) => isStale(error) && setConfirming(false) },
                )
              }
            >
              ביטול הבקשה
            </SubmitButton>
            <button type="button" className="button secondary" onClick={() => setConfirming(false)}>
              להשאיר
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function RequestDetailPage() {
  const { id = "" } = useParams();
  const me = useCurrentUser();
  const query = useQuery({
    queryKey: ["request", id],
    queryFn: () => api<RequestDetail>(`/requests/${id}`),
  });
  const r = query.data;
  const own = r?.requester.id === me.id;
  const back = !r || own ? "/requests" : "/manage/requests";
  if (query.isPending) return <Loading />;
  if (!r)
    return (
      <>
        <PageTitle back={back}>פרטי בקשה</PageTitle>
        <LoadError error={query.error} retry={() => void query.refetch()} />
      </>
    );
  const times = describeTimes(r);
  return (
    <>
      <PageTitle back={back}>{own ? TYPE_LABELS[r.type] : `${TYPE_LABELS[r.type]}: ${r.requester.name}`}</PageTitle>
      <dl className="card details">
        <div>
          <dt>סטטוס</dt>
          <dd>
            <StatusBadge status={r.status} />
          </dd>
        </div>
        {!own && (
          <div>
            <dt>מגיש/ה</dt>
            <dd>{r.requester.name}</dd>
          </div>
        )}
        <div>
          <dt>מחלקה</dt>
          <dd>{r.department.name}</dd>
        </div>
        <div>
          <dt>{r.startDate === r.endDate ? "תאריך" : "תאריכים"}</dt>
          <dd>{formatDateRange(r.startDate, r.endDate)}</dd>
        </div>
        {times && (
          <div>
            <dt>שעות</dt>
            <dd>{times}</dd>
          </div>
        )}
        {r.reason && (
          <div>
            <dt>סיבה</dt>
            <dd className="user-text">{r.reason}</dd>
          </div>
        )}
        <div>
          <dt>הוגשה</dt>
          <dd>{formatTimestamp(r.createdAt)}</dd>
        </div>
      </dl>
      {r.decision && (
        <section className={`card decision decision-${r.status}`}>
          <h2>{r.status === "approved" ? "הבקשה אושרה" : "הבקשה נדחתה"}</h2>
          <p className="muted">
            {r.decision.byName}, {formatTimestamp(r.decision.at)}
          </p>
          {r.decision.note && <p className="user-text">{r.decision.note}</p>}
        </section>
      )}
      {r.canDecide && <DecisionPanel key={r.version} request={r} />}
      {r.canEdit && <OwnerActions request={r} />}
      <History entries={r.history} />
    </>
  );
}

