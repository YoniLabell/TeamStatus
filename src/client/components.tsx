import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, NavigationType, useNavigationType } from "react-router";
import type { RequestSummary } from "../shared/api-types";
import { STATUS_LABELS, TYPE_LABELS, type RequestStatus } from "../shared/constants";
import { formatDateRange } from "../shared/dates";
import { describeTimes } from "../shared/request-rules";
import { errorMessage } from "./api";
import { BackIcon, BanIcon, CheckIcon, ClockIcon, CrossIcon, ForwardIcon, RefreshIcon, EyeIcon, EyeOffIcon } from "./icons";

/** כותרת המסך: מעדכנת את כותרת הדפדפן, ומעבירה אליה פוקוס במעבר בין מסכים */
export function PageTitle({ children, back, action }: { children: string; back?: string; action?: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const navigation = useNavigationType();
  useEffect(() => {
    document.title = `${children} · נוכחות צוות`;
  }, [children]);
  useEffect(() => {
    if (navigation !== NavigationType.Pop) ref.current?.focus({ preventScroll: true });
  }, [navigation]);
  return (
    <div className="page-title">
      {back && (
        <Link to={back} className="icon-button" aria-label="חזרה">
          <BackIcon />
        </Link>
      )}
      <h1 ref={ref} tabIndex={-1}>
        {children}
      </h1>
      {action}
    </div>
  );
}

const STATUS_ICONS = { pending: ClockIcon, approved: CheckIcon, rejected: CrossIcon, cancelled: BanIcon };

export function StatusBadge({ status }: { status: RequestStatus }) {
  const Icon = STATUS_ICONS[status];
  return (
    <span className={`status status-${status}`}>
      <Icon size={16} />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function RequestCard({ request, showRequester }: { request: RequestSummary; showRequester?: boolean }) {
  const times = describeTimes(request);
  return (
    <li>
      <Link to={`/requests/${request.id}`} className="card request-card">
        <span className="request-card-main">
          <span className="request-card-head">
            <strong>{showRequester ? request.requester.name : TYPE_LABELS[request.type]}</strong>
            <StatusBadge status={request.status} />
          </span>
          {showRequester && <span>{TYPE_LABELS[request.type]}</span>}
          <span className="muted">{formatDateRange(request.startDate, request.endDate)}</span>
          {times && <span className="muted">{times}</span>}
        </span>
        <ForwardIcon />
      </Link>
    </li>
  );
}

export function Loading({ label = "טוען…" }: { label?: string }) {
  return (
    <div className="state" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="state">
      <p>{children}</p>
      {action}
    </div>
  );
}

export function LoadError({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="state" role="alert">
      <p>{errorMessage(error)}</p>
      {retry && (
        <button type="button" className="button secondary" onClick={retry}>
          <RefreshIcon size={18} />
          ניסיון נוסף
        </button>
      )}
    </div>
  );
}

export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div className="notice notice-error" role="alert">
      {errorMessage(error)}
    </div>
  );
}

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  children: (props: {
    id: string;
    "aria-invalid": boolean | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}

export function Field({ label, error, hint, children }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error || hint ? `${id}-note` : undefined,
      })}
      {(error || hint) && (
        <span id={`${id}-note`} className={error ? "field-error" : "hint"}>
          {error ?? hint}
        </span>
      )}
    </div>
  );
}

/** שדה סיסמה עם כפתור עין. מוסתר כברירת מחדל. */
export function PasswordInput(props: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "dir">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-input">
      <input {...props} type={visible ? "text" : "password"} dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button
        type="button"
        className="icon-button"
        aria-label={visible ? "הסתרת הסיסמה" : "הצגת הסיסמה"}
        onClick={() => setVisible(!visible)}
      >
        {visible ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  );
}

/** מעביר פוקוס לשדה השגוי הראשון אחרי שליחה שנכשלה */
export function useFocusFirstError(errors: object) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (Object.keys(errors).length) {
      ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [errors]);
  return ref;
}

export function SubmitButton({
  pending,
  children,
  className = "",
  ...props
}: { pending: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...props} className={`button ${className}`} disabled={pending || props.disabled}>
      {pending && <span className="spinner small" aria-hidden="true" />}
      {pending ? "שומר…" : children}
    </button>
  );
}

export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}

/* ---------- הודעות קצרות ---------- */

type Toast = { id: number; text: string; kind: "success" | "error" };
const ToastContext = createContext<(text: string, kind?: Toast["kind"]) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const show = useCallback((text: string, kind: Toast["kind"] = "success") => {
    setToast({ id: Date.now(), text, kind });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <ToastContext value={show}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && (
          <div key={toast.id} className={`toast toast-${toast.kind}`}>
            <span>{toast.text}</span>
            <button type="button" onClick={() => setToast(null)} aria-label="סגירת ההודעה">
              ✕
            </button>
          </div>
        )}
      </div>
    </ToastContext>
  );
}
