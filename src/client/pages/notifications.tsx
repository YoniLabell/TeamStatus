import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import type { PushConfig } from "../../shared/api-types";
import { api } from "../api";
import { FormError, SubmitButton, useToast } from "../components";
import { detectDevice, isStandalone } from "../install";
import { createPushKey, disablePush, enablePush, getPushState, pushSupported } from "../push";
import { isAdmin, useCurrentUser } from "../session";

export function NotificationsCard() {
  return (
    <section className="card form" aria-labelledby="notifications-title">
      <h2 id="notifications-title">התראות</h2>
      {pushSupported() ? <Controls /> : <Unsupported />}
    </section>
  );
}

function Unsupported() {
  if (detectDevice() !== "ios" || isStandalone()) return <p>הדפדפן הזה לא תומך בהתראות.</p>;
  return (
    <p>
      באייפון ובאייפד אפשר להפעיל התראות רק אחרי ש<Link to="/install">מוסיפים את האתר למסך הבית</Link> ופותחים אותו משם.
    </p>
  );
}

/** מה נשאר להגדיר ב-Cloudflare. הרשימה מגיעה רק למנהל מערכת. */
function Setup({ missing }: { missing: PushConfig["missing"] }) {
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(await createPushKey());
      toast("המפתח הועתק. הדביקו אותו ב־Cloudflare.");
    } catch {
      toast("ההעתקה נכשלה. נסו שוב מדפדפן במחשב.", "error");
    }
  };
  return (
    <>
      <p>ההתראות עוד לא הוגדרו באתר.</p>
      {missing.includes("database") && <p>חסר עדכון של מסד הנתונים ב־Cloudflare.</p>}
      {missing.includes("key") && (
        <>
          <p>
            חסר מפתח. העתיקו מפתח חדש ושמרו אותו ב־Cloudflare כסוד בשם <code dir="ltr">PUSH_VAPID_KEY</code>. המפתח סודי: אין לשלוח
            אותו לאף אחד.
          </p>
          <button type="button" className="button secondary" onClick={() => void copy()}>
            יצירת מפתח והעתקה
          </button>
        </>
      )}
    </>
  );
}

function Controls() {
  const me = useCurrentUser();
  const toast = useToast();
  const client = useQueryClient();
  const queryKey = ["push", me.id];
  const state = useQuery({ queryKey, queryFn: () => getPushState(me) });
  const refresh = () => client.invalidateQueries({ queryKey });
  const test = useMutation({
    mutationFn: () => api("/push/test", { method: "POST" }),
    onSuccess: () => toast("נשלחה התראת ניסיון"),
  });
  const toggle = useMutation({
    mutationFn: async ({ on, publicKey }: { on: boolean; publicKey: string }) => {
      if (on) return enablePush(me, publicKey);
      await disablePush();
      return false;
    },
    onSuccess: (enabled) => {
      if (enabled) test.mutate();
    },
    onSettled: refresh,
  });

  if (state.isPending) return <p className="muted">טוען…</p>;
  if (state.isError) return <FormError error={state.error} />;
  const { publicKey, enabled, missing } = state.data;
  if (!publicKey) return <Setup missing={missing} />;
  if (Notification.permission === "denied")
    return <p>ההתראות חסומות בדפדפן. כדי להפעיל אותן, אשרו התראות לאתר הזה בהגדרות הדפדפן או המכשיר, וטענו את הדף מחדש.</p>;
  const busy = toggle.isPending || test.isPending;
  return (
    <>
      <p>
        {isAdmin(me)
          ? "התראה למכשיר הזה כשמוגשת בקשה חדשה או כשעובד נרשם."
          : "התראה למכשיר הזה כשמתקבלת החלטה בבקשה שלך."}
      </p>
      <FormError error={toggle.error ?? test.error} />
      {enabled ? (
        <div className="button-pair">
          <button type="button" className="button secondary" disabled={busy} onClick={() => test.mutate()}>
            התראת ניסיון
          </button>
          <button type="button" className="button secondary" disabled={busy} onClick={() => toggle.mutate({ on: false, publicKey })}>
            כיבוי התראות
          </button>
        </div>
      ) : (
        <SubmitButton type="button" pending={toggle.isPending} onClick={() => toggle.mutate({ on: true, publicKey })}>
          הפעלת התראות
        </SubmitButton>
      )}
    </>
  );
}
