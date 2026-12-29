import type { AppAuth, SessionUser } from "./auth";
import type { Db } from "./db/client";

declare global {
  interface Env {
    /** רשות: בלעדיו ההתראות כבויות. נוצר ב-npm run push:setup */
    PUSH_VAPID_KEY?: string;
  }
}

export interface AppEnv {
  Bindings: Env;
  Variables: { db: Db; auth: AppAuth; user: SessionUser; sessionId: string };
}
