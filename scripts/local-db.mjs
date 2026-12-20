import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// Keep development data and the admin socket private to this checkout.
const dir = resolve(".trace-db");
const port = "55432";
const env = ".env.local";
const existing = existsSync(env) ? readFileSync(env, "utf8") : "";
const initialized = existsSync(`${dir}/PG_VERSION`);
if (!initialized && existing.trim()) {
  throw new Error("Existing .env.local: configure DATABASE_URL manually and run npm run db:migrate.");
}
if (!initialized) {
  execFileSync("initdb", ["-D", dir, "--auth-local=peer", "--auth-host=scram-sha-256", "--encoding=UTF8", "--locale=C"]);
}
if (spawnSync("pg_ctl", ["-D", dir, "status"]).status !== 0) {
  execFileSync("pg_ctl", ["-D", dir, "-l", `${dir}/server.log`, "-o", `-p ${port} -h 127.0.0.1 -k "${dir}"`, "start"]);
}
if (!existing.trim()) {
  const password = randomBytes(32).toString("hex");
  const secret = randomBytes(32).toString("hex");
  execFileSync("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-h", dir, "-p", port, "-d", "postgres"], {
    input: `CREATE ROLE trace_app LOGIN PASSWORD '${password}';\nCREATE DATABASE trace OWNER trace_app;`,
  });
  appendFileSync(env, readFileSync(".env.example", "utf8")
    .replace("DATABASE_URL=", `DATABASE_URL=postgresql://trace_app:${password}@127.0.0.1:${port}/trace`)
    .replace("BETTER_AUTH_SECRET=", `BETTER_AUTH_SECRET=${secret}`), { mode: 0o600 });
  chmodSync(env, 0o600);
}
console.log(`TRACE PostgreSQL is running on 127.0.0.1:${port}.`);
