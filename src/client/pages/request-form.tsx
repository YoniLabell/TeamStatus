import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import type { RequestDetail } from "../../shared/api-types";
import { LIMITS, REQUEST_TYPES, TYPE_LABELS } from "../../shared/constants";
import { addDays, todayInIsrael } from "../../shared/dates";
import {
  allowsPast,
  isSingleDayType,
  normalizeRequest,
  validateRequest,
  type FieldErrors,
  type RequestInput,
} from "../../shared/request-rules";
import { api, ApiError, fieldErrors } from "../api";
import { Field, FormError, LoadError, Loading, PageTitle, SubmitButton, useFocusFirstError, useToast } from "../components";
import { queryClient, useCurrentUser } from "../session";

function RequestForm({
  initial,
  previousStart,
  submitLabel,
  onSubmit,
}: {
  initial: RequestInput;
  previousStart?: string;
  submitLabel: string;
  onSubmit: (input: RequestInput) => Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const formRef = useFocusFirstError(errors);
  const save = useMutation({
    mutationFn: onSubmit,
    onError: (error) => setErrors(fieldErrors(error)),
  });
  const set = (patch: Partial<RequestInput>) => setValue((v) => ({ ...v, ...patch }));

  const today = todayInIsrael();
  const single = isSingleDayType(value.type);
  const earliest = allowsPast(value.type) ? addDays(today, -LIMITS.daysBack) : today;
  const min = previousStart && previousStart < earliest ? previousStart : earliest;
  const max = addDays(today, LIMITS.daysAhead);
  const partial = value.type === "absence" && value.startDate === value.endDate;
  const conflictId = save.error instanceof ApiError ? save.error.requestId : undefined;

  return (
    <form
      ref={formRef}
      className="card form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending) return;
        save.reset();
        const input = normalizeRequest(value);
        const found = validateRequest(input, todayInIsrael(), previousStart);
        setErrors(found);
        if (!Object.keys(found).length) save.mutate(input);
      }}
    >
      <fieldset className="type-picker">
        <legend>סוג הבקשה</legend>
        {REQUEST_TYPES.map((type) => (
          <label key={type}>
            <input
              type="radio"
              name="type"
              value={type}
              checked={value.type === type}
              onChange={() => {
                set({ type });
                setErrors({});
              }}
            />
            <span>{TYPE_LABELS[type]}</span>
          </label>
        ))}
      </fieldset>

      <div className="field-pair">
        <Field label={single ? "תאריך" : "מתאריך"} error={errors.startDate}>
          {(props) => (
            <input
              {...props}
              type="date"
              required
              min={min}
              max={max}
              value={value.startDate}
              onChange={(e) => {
                const startDate = e.target.value;
                set({ startDate, ...(value.endDate < startDate ? { endDate: startDate } : {}) });
              }}
            />
          )}
        </Field>
        {!single && (
          <Field label="עד תאריך (כולל)" error={errors.endDate}>
            {(props) => (
              <input
                {...props}
                type="date"
                required
                min={value.startDate}
                value={value.endDate}
                onChange={(e) => set({ endDate: e.target.value })}
              />
            )}
          </Field>
        )}
      </div>

      {value.type === "late" && (
        <Field label="שעת הגעה צפויה" error={errors.toTime}>
          {(props) => (
            <input
              {...props}
              type="time"
              required
              value={value.toTime ?? ""}
              onChange={(e) => set({ toTime: e.target.value })}
            />
          )}
        </Field>
      )}
      {value.type === "early_leave" && (
        <Field label="שעת יציאה מבוקשת" error={errors.fromTime}>
          {(props) => (
            <input
              {...props}
              type="time"
              required
              value={value.fromTime ?? ""}
              onChange={(e) => set({ fromTime: e.target.value })}
            />
          )}
        </Field>
      )}
      {partial && (
        <div className="field-pair">
          <Field label="משעה (לא חובה)" error={errors.fromTime} hint="ליום מלא, להשאיר ריק">
            {(props) => (
              <input
                {...props}
                type="time"
                value={value.fromTime ?? ""}
                onChange={(e) => set({ fromTime: e.target.value })}
              />
            )}
          </Field>
          <Field label="עד שעה (לא חובה)" error={errors.toTime}>
            {(props) => (
              <input
                {...props}
                type="time"
                value={value.toTime ?? ""}
                onChange={(e) => set({ toTime: e.target.value })}
              />
            )}
          </Field>
        </div>
      )}

      <Field
        label={value.type === "sick" ? "הערה (לא חובה)" : "סיבה קצרה"}
        error={errors.reason}
        hint={value.type === "sick" ? "אין צורך לכתוב פרטים רפואיים" : `עד ${LIMITS.reasonMax} תווים`}
      >
        {(props) => (
          <textarea
            {...props}
            rows={3}
            maxLength={LIMITS.reasonMax}
            value={value.reason}
            onChange={(e) => set({ reason: e.target.value })}
          />
        )}
      </Field>

      <FormError error={save.error} />
      {conflictId && <Link to={`/requests/${conflictId}`}>לבקשה הקיימת</Link>}
      <SubmitButton type="submit" pending={save.isPending}>
        {submitLabel}
      </SubmitButton>
    </form>
  );
}

const refreshRequests = (detail: RequestDetail) => {
  queryClient.setQueryData(["request", detail.id], detail);
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["requests"] }),
    queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
  ]);
};

export function NewRequestPage() {
  const me = useCurrentUser();
  const navigate = useNavigate();
  const toast = useToast();
  // אותו תוכן = אותו מפתח, ולכן ניסיון חוזר אחרי ניתוק אינו יוצר בקשה שנייה
  const attempt = useRef({ content: "", key: "" });
  const today = todayInIsrael();

  if (!me.department) return <Navigate to="/" replace />;
  return (
    <>
      <PageTitle back="/">בקשה חדשה</PageTitle>
      <RequestForm
        initial={{ type: "late", startDate: today, endDate: today, fromTime: null, toTime: null, reason: "" }}
        submitLabel="שליחת הבקשה"
        onSubmit={async (input) => {
          const content = JSON.stringify(input);
          if (attempt.current.content !== content) attempt.current = { content, key: crypto.randomUUID() };
          const detail = await api<RequestDetail>("/requests", {
            method: "POST",
            body: { ...input, clientKey: attempt.current.key },
          });
          void refreshRequests(detail);
          toast("הבקשה נשמרה וממתינה לאישור");
          await navigate(`/requests/${detail.id}`, { replace: true });
        }}
      />
    </>
  );
}

export function EditRequestPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const query = useQuery({
    queryKey: ["request", id],
    queryFn: () => api<RequestDetail>(`/requests/${id}`),
    // רענון ברקע לא יחליף טופס שנמצא בעריכה
    refetchOnWindowFocus: false,
  });
  const [loaded, setLoaded] = useState<RequestDetail | null>(null);
  if (query.data && !loaded && !query.isFetching) setLoaded(query.data);

  if (query.isError && !loaded)
    return (
      <>
        <PageTitle back="/requests">עריכת בקשה</PageTitle>
        <LoadError error={query.error} retry={() => void query.refetch()} />
      </>
    );
  if (!loaded) return <Loading />;
  if (!loaded.canEdit) return <Navigate to={`/requests/${id}`} replace />;
  return (
    <>
      <PageTitle back={`/requests/${id}`}>עריכת בקשה</PageTitle>
      <RequestForm
        initial={loaded}
        previousStart={loaded.startDate}
        submitLabel="שמירת השינויים"
        onSubmit={async (input) => {
          try {
            const detail = await api<RequestDetail>(`/requests/${id}`, {
              method: "PUT",
              body: { ...input, version: loaded.version },
            });
            void refreshRequests(detail);
            toast("השינויים נשמרו");
          } catch (error) {
            if (!(error instanceof ApiError) || error.code !== "CONFLICT") throw error;
            await queryClient.invalidateQueries({ queryKey: ["request", id] });
            toast("הבקשה השתנתה בינתיים והעריכה לא נשמרה. זה המצב העדכני.", "error");
          }
          await navigate(`/requests/${id}`, { replace: true });
        }}
      />
    </>
  );
}
