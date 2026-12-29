import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { routePath } from "hono/route";
import { secureHeaders } from "hono/secure-headers";
import type { ApiErrorBody } from "../shared/api-types";
import { getAuth } from "./auth";
import { createDb } from "./db/client";
import type { AppEnv } from "./env";
import { AppError } from "./lib/errors";
import { requirePasswordChanged, requireSession, sameOriginJson } from "./lib/middleware";
import { adminRoutes } from "./routes/admin";
import { authRoutes } from "./routes/auth";
import { managerRoutes } from "./routes/manager";
import { meRoutes } from "./routes/me";
import { pushRoutes } from "./routes/push";
import { requestRoutes } from "./routes/requests";

export { PasswordHasher } from "./password-hasher";

const app = new Hono<AppEnv>().basePath("/api");

const errorBody = (code: string, message: string, extra: AppError["extra"] = {}): ApiErrorBody => ({
  error: { code, message, ...extra },
});

app.onError((error, c) => {
  c.header("Cache-Control", "no-store");
  if (error instanceof AppError) {
    return c.json(errorBody(error.code, error.message, error.extra), error.status);
  }
  if (error instanceof SyntaxError) {
    return c.json(errorBody("BAD_JSON", "הבקשה אינה תקינה"), 400);
  }
  // בלי גוף הבקשה, פרמטרים או headers. הודעות של שגיאות SQL עלולות לכלול ערכים.
  console.error("unhandled", c.req.method, routePath(c), error.name);
  if (error.cause instanceof Error) console.error("cause", error.cause.message);
  else if (!error.message.startsWith("Failed query")) console.error(error.message);
  return c.json(errorBody("INTERNAL", "אירעה שגיאה בשרת. נסו שוב בעוד רגע."), 500);
});
app.notFound((c) => c.json(errorBody("NOT_FOUND", "הכתובת לא נמצאה"), 404));

app.use(secureHeaders());
app.use(async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});
app.use(
  bodyLimit({
    maxSize: 16 * 1024,
    onError: () => {
      throw new AppError(413, "TOO_LARGE", "הבקשה גדולה מדי");
    },
  }),
);
app.use(sameOriginJson);
app.get("/health", (c) => c.json({ ok: true }));

app.use(async (c, next) => {
  c.set("db", createDb(c.env.DB));
  c.set("auth", getAuth(c.env, new URL(c.req.url).origin));
  await next();
});

app.route("/auth", authRoutes);
app.use(requireSession);
app.route("/me", meRoutes);
app.use(requirePasswordChanged);
app.route("/requests", requestRoutes);
app.route("/push", pushRoutes);
app.route("/manager", managerRoutes);
app.route("/admin", adminRoutes);

export default app;
