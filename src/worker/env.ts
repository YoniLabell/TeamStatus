import type { AppAuth, SessionUser } from "./auth";
import type { Db } from "./db/client";

export interface AppEnv {
  Bindings: Env;
  Variables: { db: Db; auth: AppAuth; user: SessionUser };
}
