import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { foundationSql, schemaIsCurrentSql, seedSql } from "./database-bootstrap";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

const client = postgres(process.env.DATABASE_URL, { prepare: false });
export const db = drizzle(client);

let bootstrap: Promise<unknown> | undefined;

export function shouldSeedDemo(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.FAMILY_DRILL_SEED_DEMO === "true") return true;
  if (env.FAMILY_DRILL_SEED_DEMO === "false") return false;
  return env.VERCEL_ENV !== "production";
}

// Every cold start checks the schema once. The ALTER statements take table locks, so they only run
// when the schema is behind, and a lock timeout keeps a slow reader from stalling every request.
export function ensureSchema() {
  if (!bootstrap) {
    bootstrap = client.begin(async (transaction) => {
      await transaction`select pg_advisory_xact_lock(1178943932)`;
      const [{ current }] = await transaction.unsafe(schemaIsCurrentSql);
      if (current) return;
      await transaction`set local lock_timeout = '10s'`;
      await transaction.unsafe(foundationSql);
      if (shouldSeedDemo()) await transaction.unsafe(seedSql);
    });
    bootstrap.catch(() => { bootstrap = undefined; });
  }
  return bootstrap;
}
