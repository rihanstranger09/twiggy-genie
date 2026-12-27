import { spawnSync } from "node:child_process";
import { chmodSync } from "node:fs";
import path from "node:path";

// Prisma 7 generates this client through WASM. On Unix, satisfy its legacy
// native-engine presence check with a local no-op so generation also works in
// offline/restricted sandboxes. Windows uses the standard Prisma distribution.
const env = { ...process.env };
if (process.platform !== "win32" && !env.PRISMA_SCHEMA_ENGINE_BINARY) {
  const noop = path.join(process.cwd(), "scripts", "noop-engine.cjs");
  chmodSync(noop, 0o755);
  env.PRISMA_SCHEMA_ENGINE_BINARY = noop;
}
const cli = path.join(process.cwd(), "node_modules", "prisma", "build", "index.js");
const result = spawnSync(process.execPath, [cli, "generate", ...process.argv.slice(2)], {
  cwd: process.cwd(),
  env,
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
