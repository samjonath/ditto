import pg from "pg";
import { config } from "../config.js";

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  ssl: config.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
  max: 10,
});

pool.on("error", (err) => {
  console.error("[db] idle client error", err.message);
});

export type Queryable = Pick<pg.PoolClient, "query">;

/** Parameterized query returning typed rows. Never interpolate values into SQL. */
export async function q<T extends pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
  db: Queryable = pool,
): Promise<T[]> {
  const res = await db.query<T>(sql, params);
  return res.rows;
}

export async function q1<T extends pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
  db: Queryable = pool,
): Promise<T | undefined> {
  const rows = await q<T>(sql, params, db);
  return rows[0];
}

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** pgvector literal: '[0.1,0.2,...]' */
export function toVector(v: number[]): string {
  return `[${v.join(",")}]`;
}
