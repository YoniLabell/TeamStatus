import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate } from "react-router";
import { LIMITS } from "../../shared/constants";
import { isValidUsername, USERNAME, USERNAME_HINT, usernameError } from "../../shared/username";
import { api, fieldErrors } from "../api";
import { Field, FormError, LoadError, Loading, PageTitle, SubmitButton, useFocusFirstError } from "../components";
import { useMe } from "../session";

export function RegisterPage() {
  const me = useMe();
  const departments = useQuery({
    queryKey: ["register", "departments"],
    queryFn: () => api<{ items: { id: string; name: string }[] }>("/auth/departments"),
  });
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstError(errors);
  const register = useMutation({
    mutationFn: () =>
      api("/auth/register", {
        method: "POST",
        body: { name, username, password, departmentId: departmentId || null },
      }),
    onError: (error) => setErrors(fieldErrors(error)),
  });

  if (me.isPending || departments.isPending) return <Loading />;
  if (me.data) return <Navigate to="/" replace />;
  if (!departments.data) return <LoadError error={departments.error} retry={() => void departments.refetch()} />;
  if (register.isSuccess) {
    return (
      <main className="narrow login">
        <PageTitle>ההרשמה נשלחה</PageTitle>
        <div className="card form" role="status">
          <p>מנהל המערכת צריך לאשר את ההרשמה. אחרי האישור אפשר להיכנס עם שם המשתמש והסיסמה שבחרת.</p>
        </div>
        <Link to="/login" className="button">
          למסך הכניסה
        </Link>
      </main>
    );
  }
  const options = departments.data.items;
  return (
    <main className="narrow">
      <PageTitle back="/login">הרשמה</PageTitle>
      <form
        ref={formRef}
        className="card form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          register.reset();
          const found: Record<string, string> = {};
          if (name.trim().length < 2) found.name = "יש להזין שם מלא";
          if (!isValidUsername(username)) found.username = usernameError;
          if (options.length && !departmentId) found.departmentId = "יש לבחור מחלקה";
          if (password.length < LIMITS.passwordMin)
            found.password = `הסיסמה צריכה לכלול לפחות ${LIMITS.passwordMin} תווים`;
          else if (password !== repeat) found.repeat = "הסיסמאות אינן זהות";
          setErrors(found);
          if (!Object.keys(found).length) register.mutate();
        }}
      >
        <Field label="שם מלא" error={errors.name}>
          {(props) => (
            <input
              {...props}
              autoComplete="name"
              maxLength={LIMITS.nameMax}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="שם משתמש" error={errors.username} hint={USERNAME_HINT}>
          {(props) => (
            <input
              {...props}
              dir="ltr"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={USERNAME.max}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          )}
        </Field>
        {options.length > 0 && (
          <Field label="מחלקה" error={errors.departmentId}>
            {(props) => (
              <select {...props} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                <option value="">בחירת מחלקה</option>
                {options.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label="סיסמה" error={errors.password} hint={`לפחות ${LIMITS.passwordMin} תווים`}>
          {(props) => (
            <input
              {...props}
              type="password"
              dir="ltr"
              autoComplete="new-password"
              maxLength={LIMITS.passwordMax}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <Field label="הסיסמה שוב" error={errors.repeat}>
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
        <FormError error={register.error} />
        <SubmitButton type="submit" pending={register.isPending}>
          שליחת ההרשמה
        </SubmitButton>
      </form>
    </main>
  );
}
