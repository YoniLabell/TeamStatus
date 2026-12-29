import { DurableObject } from "cloudflare:workers";
import { hashPassword, verifyPassword } from "better-auth/crypto";

/**
 * מריץ את scrypt של Better Auth, ללא שינוי בפרמטרים, מחוץ למכסת ה-CPU של בקשת ה-Worker.
 * האובייקט אינו שומר דבר: לא סיסמאות ולא גיבובים.
 */
export class PasswordHasher extends DurableObject<Env> {
  hash(password: string): Promise<string> {
    return hashPassword(password);
  }

  verify(hash: string, password: string): Promise<boolean> {
    return verifyPassword({ hash, password });
  }
}

/** פיזור על כמה מופעים, כדי שכניסות במקביל לא ימתינו זו לזו */
const SHARDS = 8;

export function getPasswordHasher(env: Env) {
  const shard = crypto.getRandomValues(new Uint8Array(1))[0]! % SHARDS;
  return env.PASSWORD_HASHER.getByName(`hasher-${shard}`);
}
