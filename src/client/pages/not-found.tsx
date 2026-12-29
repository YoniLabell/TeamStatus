import { Link } from "react-router";
import { PageTitle } from "../components";

export function NotFoundPage() {
  return (
    <>
      <PageTitle>הדף לא נמצא</PageTitle>
      <div className="state">
        <p>ייתכן שהקישור שגוי או שהדף הוסר.</p>
        <Link to="/" className="button">
          לדף הבית
        </Link>
      </div>
    </>
  );
}
