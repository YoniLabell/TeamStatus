import { PageTitle } from "../components";
import { detectDevice, isStandalone, useInstallPrompt, type Device } from "../install";

const STEPS: Record<Device, { title: string; steps: string[] }> = {
  ios: {
    title: "באייפון או באייפד",
    steps: [
      "פותחים את האתר ב־Safari.",
      "מקישים על כפתור השיתוף (ריבוע עם חץ כלפי מעלה). אם הוא לא מופיע, מחפשים אותו בתפריט ⋯.",
      "גוללים ובוחרים ״הוספה למסך הבית״.",
      "מקישים על ״הוסף״.",
    ],
  },
  android: {
    title: "באנדרואיד",
    steps: [
      "פותחים את האתר ב־Chrome.",
      "מקישים על תפריט שלוש הנקודות ⋮.",
      "בוחרים ״הוספה למסך הבית״ או ״התקנת האפליקציה״.",
      "מאשרים.",
    ],
  },
  desktop: {
    title: "במחשב",
    steps: [
      "ב־Chrome או ב־Edge: מחפשים סמל התקנה בקצה שורת הכתובת, ואם הוא לא מופיע, בתפריט הדפדפן.",
      "אפשר גם פשוט לשמור סימנייה. האתר עובד אותו דבר.",
    ],
  },
};

export function InstallPage() {
  const install = useInstallPrompt();
  const device = detectDevice();
  const { title, steps } = STEPS[device];
  return (
    <>
      <PageTitle back="/account">הוספה למסך הבית</PageTitle>
      {isStandalone() ? (
        <p className="card">האתר כבר פתוח ממסך הבית.</p>
      ) : (
        <>
          <p>קיצור דרך פותח את האתר בהקשה אחת, במסך מלא. לא חובה: האתר עובד גם בגלישה רגילה.</p>
          {install && device !== "ios" && (
            <button type="button" className="button" onClick={() => void install()}>
              הוספה עכשיו
            </button>
          )}
          <section className="card">
            <h2>{title}</h2>
            <ol className="steps">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </section>
        </>
      )}
    </>
  );
}
