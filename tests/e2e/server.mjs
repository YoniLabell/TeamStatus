import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { createVapidKey, root, wrangler } from "../../scripts/lib.mjs";

const port = process.argv[2];
const state = join(root, ".wrangler", "e2e");
const node = (...args) => {
  const { status } = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit" });
  if (status !== 0) process.exit(status ?? 1);
};

rmSync(state, { recursive: true, force: true });
if (!process.env.E2E_SKIP_BUILD) node("node_modules/vite/bin/vite.js", "build");
wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", state]);
node("scripts/seed-local.mjs", "--persist-to", state);

const secret = randomBytes(32).toString("hex");
const child = spawn(
  process.execPath,
  [
    "node_modules/wrangler/bin/wrangler.js",
    "dev",
    "--port", port,
    "--persist-to", state,
    "--var", `BETTER_AUTH_SECRET:${secret}`,
    "--var", `PUSH_VAPID_KEY:${createVapidKey()}`,
    "--show-interactive-dev-session=false",
  ],
  { cwd: root, stdio: "inherit" },
);
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));
