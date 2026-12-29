import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { LIMITS } from "../../shared/constants";
import { api, fieldErrors } from "../api";
import { Field, FormError, Loading, PageTitle, SubmitButton, useFocusFirstError, useToast } from "../components";
import { clearSession, queryClient, safeNext, useMe } from "../session";

/** כניסת מנהל מובילה ישר ללוח השנה. ההרשאה עצמה נבדקת בשרת, ולא לפי הדף שדרכו נכנסו. */
export function LoginPage({ admin = false }: { admin?: boolean }) {
  const me = useMe();
  const [params] = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const signIn = useMutation({
    mutationFn: () => api("/auth/sign-in", { method: "POST", body: { username, password } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["me"] }),
  });

  if (me.isPending) return <Loading />;
  if (me.data) return <Navigate to={admin ? "/admin/calendar" : safeNext(params.get("next"))} replace />;
  return (
    <main className="narrow login">
      <img src="/favicon.svg" alt="" width="64" height="64" />
      <PageTitle>{admin ? "כניסת מנהל מערכת" : "כניסה"}</PageTitle>
      <form
        className="card form"
        onSubmit={(event) => {
          event.preventDefault();
          signIn.mutate();
        }}
      >
        <Field label="שם משתמש">
          {(props) => (
            <input
              {...props}
              dir="ltr"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          )}
        </Field>
        <Field label="סיסמה">
          {(props) => (
            <input
              {...props}
              type="password"
              dir="ltr"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <FormError error={signIn.error} />
        <SubmitButton type="submit" pending={signIn.isPending}>
          כניסה
        </SubmitButton>
      </form>
      {admin ? (
        <Link to="/login" className="button secondary">
          לכניסת עובדים
        </Link>
      ) : (
        <>
          <Link to="/register" className="button secondary">
            הרשמה לעובדים חדשים
          </Link>
          <Link to="/login/admin" className="button text">
            כניסת מנהל מערכת
          </Link>
          <p className="muted center">שכחת סיסמה? מנהל המערכת יכול להנפיק סיסמה זמנית.</p>
        </>
      )}
    </main>
  );
}

export function ChangePasswordPage({ forced = false }: { forced?: boolean }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstError(errors);
  const change = useMutation({
    mutationFn: () =>
      api("/auth/change-password", {
        method: "POST",
        body: { currentPassword: current, newPassword: next },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      toast("הסיסמה הוחלפה. מכשירים אחרים נותקו.");
      if (!forced) await navigate("/account");
    },
    onError: (error) => setErrors(fieldErrors(error)),
  });
  const signOut = useMutation({
    mutationFn: () => api("/auth/sign-out", { method: "POST" }),
    onSuccess: clearSession,
  });

  return (
    <>
      <PageTitle back={forced ? undefined : "/account"}>{forced ? "בחירת סיסמה חדשה" : "החלפת סיסמה"}</PageTitle>
      {forced && <p>הסיסמה שקיבלת היא זמנית. כדי להמשיך, יש לבחור סיסמה משלך.</p>}
      <form
        ref={formRef}
        className="card form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          change.reset();
          const found: Record<string, string> = {};
          if (!current) found.currentPassword = "יש להזין את הסיסמה הנוכחית";
          if (next.length < LIMITS.passwordMin)
            found.newPassword = `הסיסמה צריכה לכלול לפחות ${LIMITS.passwordMin} תווים`;
          else if (next !== repeat) found.repeat = "הסיסמאות אינן זהות";
          setErrors(found);
          if (!Object.keys(found).length) change.mutate();
        }}
      >
        <Field label={forced ? "הסיסמה הזמנית" : "הסיסמה הנוכחית"} error={errors.currentPassword}>
          {(props) => (
            <input
              {...props}
              type="password"
              dir="ltr"
              autoComplete="current-password"
              maxLength={LIMITS.passwordMax}
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          )}
        </Field>
        <Field label="סיסמה חדשה" error={errors.newPassword} hint={`לפחות ${LIMITS.passwordMin} תווים`}>
          {(props) => (
            <input
              {...props}
              type="password"
              dir="ltr"
              autoComplete="new-password"
              maxLength={LIMITS.passwordMax}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          )}
        </Field>
        <Field label="הסיסמה החדשה שוב" error={errors.repeat}>
          {(props) => (
            <input
              {...props}
              type="password"
              dir="ltr"
              autoComplete="new-password"
              maxLength={LIMITS.passwordMax}
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
            />
          )}
        </Field>
        <FormError error={change.error} />
        <SubmitButton type="submit" pending={change.isPending}>
          החלפת סיסמה
        </SubmitButton>
        {forced && (
          <button type="button" className="button text" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
            יציאה
          </button>
        )}
      </form>
    </>
  );
}
