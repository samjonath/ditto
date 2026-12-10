import pg from "pg";

/** Creates a throwaway test database next to the dev database (never touches dev data). */
export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://app:app@localhost:5433/app_test");
  const dbName = url.pathname.slice(1);
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await client.query(`CREATE DATABASE "${dbName}"`);
  await client.end();
}
