import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router";
import { ROLE_LABELS } from "../../shared/constants";
import { api } from "../api";
import { FormError, PageTitle } from "../components";
import { ForwardIcon } from "../icons";
import { isStandalone } from "../install";
import { clearSession, isManager, useCurrentUser } from "../session";
import { setTheme, useThemeChoice, type ThemeChoice } from "../theme";

const THEMES: Record<ThemeChoice, string> = { auto: "לפי המכשיר", light: "בהיר", dark: "כהה" };

export function AccountPage() {
  const me = useCurrentUser();
  const theme = useThemeChoice();
  const signOut = useMutation({
    mutationFn: () => api("/auth/sign-out", { method: "POST" }),
    onSuccess: clearSession,
  });
  return (
    <>
      <PageTitle>החשבון שלי</PageTitle>
      <dl className="card details">
        <div>
          <dt>שם</dt>
          <dd>{me.name}</dd>
        </div>
        <div>
          <dt>שם משתמש</dt>
          <dd>
            <bdi>{me.username}</bdi>
          </dd>
        </div>
        <div>
          <dt>תפקיד</dt>
          <dd>{ROLE_LABELS[me.role]}</dd>
        </div>
        <div>
          <dt>מחלקה</dt>
          <dd>{me.department?.name ?? "לא שויכה מחלקה"}</dd>
        </div>
        {isManager(me) && (me.role === "admin" || me.managedDepartments.length > 0) && (
          <div>
            <dt>בניהולך</dt>
            <dd>{me.role === "admin" ? "כל המחלקות" : me.managedDepartments.map((d) => d.name).join(", ")}</dd>
          </div>
        )}
      </dl>
      <fieldset className="card type-picker">
        <legend className="visually-hidden">מראה</legend>
        {(Object.keys(THEMES) as ThemeChoice[]).map((choice) => (
          <label key={choice}>
            <input type="radio" name="theme" checked={theme === choice} onChange={() => setTheme(choice)} />
            <span>{THEMES[choice]}</span>
          </label>
        ))}
      </fieldset>
      <ul className="stack">
        <li>
          <Link to="/account/password" className="card row-link">
            החלפת סיסמה <ForwardIcon />
          </Link>
        </li>
        {!isStandalone() && (
          <li>
            <Link to="/install" className="card row-link">
              הוספה למסך הבית <ForwardIcon />
            </Link>
          </li>
        )}
      </ul>
      <FormError error={signOut.error} />
      <button
        type="button"
        className="button secondary"
        onClick={() => signOut.mutate()}
        disabled={signOut.isPending}
      >
        יציאה מהחשבון
      </button>
    </>
  );
}
