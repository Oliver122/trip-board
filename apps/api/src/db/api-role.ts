import type { Pool } from 'pg'

/** The login of the API in production (R-79-01). It owns nothing. */
export const apiRole = 'tripboard_api'

/** Tables the API may only add rows to and read (R-79-03). */
const appendOnlyTables = ['public.admin_audit_log']

/**
 * Functions the API calls itself. Trigger functions are not listed: Postgres
 * runs them without asking for the right to execute them.
 */
const calledFunctions = ['public.snapshot_daily_metrics(date)']

/**
 * Creates the role when it is missing, sets its password and gives it exactly
 * the rights it needs (R-79-02). Runs as the owner after every migration, so
 * tables of later migrations are covered. All in one transaction: a running
 * API never sees a moment without rights.
 */
export async function setUpApiRole(
  owner: Pool,
  password: string,
  name: string = apiRole,
): Promise<void> {
  const client = await owner.connect()
  try {
    const role = client.escapeIdentifier(name)
    const {
      rows: [current],
    } = await client.query<{ database: string; exists: boolean }>(
      `SELECT current_database() AS database,
              EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS exists`,
      [name],
    )
    const database = client.escapeIdentifier(current!.database)
    // Views stay read-only: they run with the rights of the owner, so writing
    // through one could reach a table the role may not change.
    const views = await client.query<{ name: string }>(
      `SELECT format('%I.%I', schemaname, viewname) AS name
       FROM pg_views WHERE schemaname = 'public'`,
    )

    await client.query('BEGIN')
    try {
      await client.query(`
        ${current!.exists ? '' : `CREATE ROLE ${role};`}
        ALTER ROLE ${role} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
          NOREPLICATION NOBYPASSRLS PASSWORD ${client.escapeLiteral(password)};

        REVOKE ALL ON DATABASE ${database} FROM PUBLIC, ${role};
        REVOKE ALL ON SCHEMA public FROM PUBLIC, ${role};
        REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, ${role};
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, ${role};
        REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, ${role};

        GRANT CONNECT ON DATABASE ${database} TO ${role};
        GRANT USAGE ON SCHEMA public TO ${role};
        GRANT SELECT, INSERT, UPDATE, DELETE
          ON ALL TABLES IN SCHEMA public TO ${role};
        REVOKE UPDATE, DELETE ON ${appendOnlyTables.join(', ')} FROM ${role};
        ${views.rows.map((view) => `REVOKE INSERT, UPDATE, DELETE ON ${view.name} FROM ${role};`).join('\n')}
        GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${role};
        GRANT EXECUTE ON FUNCTION ${calledFunctions.join(', ')} TO ${role};
      `)
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    }
  } finally {
    client.release()
  }
}
