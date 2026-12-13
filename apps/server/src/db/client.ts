import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import pg from "pg";
import { schema } from "./schema.ts";

export type AppDatabase = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

export type SqlRunner = {
  exec(sql: string): Promise<unknown>;
  query<R extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: R[] }>;
  dedicated?<T>(work: (runner: SqlRunner) => Promise<T>): Promise<T>;
};

export type DatabaseHandle = {
  db: AppDatabase;
  sql: SqlRunner;
  close(): Promise<void>;
};

const STATEMENT_TIMEOUT_MS = 15_000;

export function createPostgresDatabase(connectionString: string, max = 10): DatabaseHandle {
  const pool = new pg.Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: STATEMENT_TIMEOUT_MS,
    application_name: "ardia-server",
  });
  pool.on("error", () => {});
  const db = drizzlePg(pool, { schema });
  const sql: SqlRunner = {
    async exec(statement: string) {
      await pool.query(statement);
    },
    async query<R extends Record<string, unknown>>(statement: string, params?: unknown[]) {
      const result = await pool.query<R>(statement, params);
      return { rows: result.rows };
    },
    async dedicated<T>(work: (runner: SqlRunner) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query("SET statement_timeout = 0");
        return await work({
          async exec(statement: string) {
            await client.query(statement);
          },
          async query<R extends Record<string, unknown>>(statement: string, params?: unknown[]) {
            const result = await client.query<R>(statement, params);
            return { rows: result.rows };
          },
        });
      } finally {
        let broken = false;
        try {
          await client.query(`SET statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
        } catch {
          broken = true;
        } finally {
          client.release(broken);
        }
      }
    },
  };
  return {
    db,
    sql,
    async close() {
      await pool.end();
    },
  };
}

export async function createPgliteDatabase(dataDir?: string): Promise<DatabaseHandle> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = drizzlePglite(client, { schema });
  const sql: SqlRunner = {
    async exec(statement: string) {
      await client.exec(statement);
    },
    async query<R extends Record<string, unknown>>(statement: string, params?: unknown[]) {
      const result = await client.query<R>(statement, params);
      return { rows: result.rows };
    },
  };
  return {
    db,
    sql,
    async close() {
      await client.close();
    },
  };
}
