import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router";
import { ROLE_LABELS } from "../../shared/constants";
import { api } from "../api";
import { FormError, PageTitle } from "../components";
import { ForwardIcon } from "../icons";
import { isStandalone } from "../install";
import { clearSession, useCurrentUser } from "../session";

export function AccountPage() {
  const me = useCurrentUser();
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
          <dt>מייל</dt>
          <dd>
            <bdi>{me.email}</bdi>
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
        {me.managedDepartments.length > 0 && (
          <div>
            <dt>בניהולך</dt>
            <dd>{me.managedDepartments.map((d) => d.name).join(", ")}</dd>
          </div>
        )}
      </dl>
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
