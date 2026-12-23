import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setUpApiRole } from './api-role.js'
import { createTestDatabase, type TestDatabase } from './test-db.js'

const hasDb = Boolean(process.env.DATABASE_URL)
const denied = { code: '42501' }

// The role of a test database carries the database's name instead of
// `tripboard_api`; everything else is what `migrate` does on the server.
describe.skipIf(!hasDb)('the database login of the API', () => {
  let db: TestDatabase
  let role: string

  beforeAll(async () => {
    db = await createTestDatabase()
    role = decodeURIComponent(new URL(db.url).username)
  })

  afterAll(async () => {
    await db?.drop()
  })

  it('T-79-01 T-79-04 is what the API tests log in with: no superuser, owns nothing, in no other role', async () => {
    const { rows } = await db.pool.query(`
      SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication,
             rolbypassrls,
             (SELECT count(*)::int FROM pg_shdepend
              WHERE refobjid = r.oid AND deptype = 'o') AS owned,
             (SELECT count(*)::int FROM pg_auth_members
              WHERE member = r.oid) AS memberships
      FROM pg_roles r WHERE rolname = session_user AND rolname = current_user
    `)
    expect(rows).toEqual([
      {
        rolname: role,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
        owned: 0,
        memberships: 0,
      },
    ])
  })

  it('T-79-01 reads and writes the rows of every table, and only adds to the audit log', async () => {
    // One plain column per table is enough: rights are given per table.
    const { rows: tables } = await db.owner.query<{
      name: string
      col: string
    }>(`
      SELECT t.table_name AS name, min(c.column_name) AS col
      FROM information_schema.tables t
      JOIN information_schema.columns c USING (table_schema, table_name)
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
        AND c.is_identity = 'NO' AND c.is_generated = 'NEVER'
      GROUP BY t.table_name ORDER BY t.table_name
    `)
    expect(tables.length).toBeGreaterThan(20)
    for (const { name, col } of tables) {
      const run = (sql: string) => db.pool.query(sql)
      await run(`SELECT * FROM ${name} LIMIT 1`)
      await run(
        `INSERT INTO ${name} (${col}) SELECT ${col} FROM ${name} WHERE false`,
      )
      const update = run(`UPDATE ${name} SET ${col} = ${col} WHERE false`)
      const remove = run(`DELETE FROM ${name} WHERE false`)
      if (name === 'admin_audit_log') {
        await expect(update).rejects.toMatchObject(denied)
        await expect(remove).rejects.toMatchObject(denied)
      } else {
        await expect(update, name).resolves.toBeDefined()
        await expect(remove, name).resolves.toBeDefined()
      }
    }
  })

  it('T-79-01 cannot change the structure, run programs or become the owner', async () => {
    const owner = new URL(db.ownerUrl).username
    for (const sql of [
      'CREATE TABLE mine (id int)',
      'CREATE TEMP TABLE mine (id int)',
      'CREATE SCHEMA mine',
      `CREATE FUNCTION mine() RETURNS int LANGUAGE sql AS 'SELECT 1'`,
      'DROP TABLE trips',
      'ALTER TABLE trips ADD COLUMN mine int',
      'TRUNCATE admin_audit_log',
      'TRUNCATE trips CASCADE',
      `COPY trips TO PROGRAM 'cat >/dev/null'`,
      `COPY (SELECT 1) TO '/tmp/mine'`,
      `SELECT pg_read_file('/etc/passwd')`,
      'SELECT * FROM pg_authid',
      'SELECT * FROM drizzle.__drizzle_migrations',
      'CREATE ROLE mine SUPERUSER',
      `SET ROLE "${owner}"`,
      `ALTER ROLE "${role}" SUPERUSER`,
    ]) {
      await expect(db.pool.query(sql), sql).rejects.toMatchObject(denied)
    }
  })

  it('T-79-01 reads views but writes through none', async () => {
    const { rows } = await db.owner.query<{ view: string; writable: boolean }>(
      `SELECT viewname AS view,
              has_table_privilege($1, format('public.%I', viewname),
                                  'INSERT, UPDATE, DELETE') AS writable
       FROM pg_views WHERE schemaname = 'public'`,
      [role],
    )
    expect(rows.length).toBeGreaterThan(0)
    for (const { view, writable } of rows) {
      await db.pool.query(`SELECT * FROM ${view} LIMIT 1`)
      expect(writable, view).toBe(false)
    }
  })

  it('T-79-01 deletes a user whom the audit log names; the entry stays', async () => {
    const user = await db.pool.query<{ id: string }>(
      `INSERT INTO users (discord_id, username)
       VALUES ('100000000000007901', 'named') RETURNING id`,
    )
    const id = user.rows[0]!.id
    const entry = await db.pool.query<{ id: string }>(
      `INSERT INTO admin_audit_log (admin_id, target_user_id, action)
       VALUES ($1, $1, 'user.suspend') RETURNING id`,
      [id],
    )
    await db.pool.query('DELETE FROM users WHERE id = $1', [id])
    const { rows } = await db.pool.query(
      'SELECT admin_id, target_user_id, action FROM admin_audit_log WHERE id = $1',
      [entry.rows[0]!.id],
    )
    expect(rows).toEqual([
      { admin_id: null, target_user_id: null, action: 'user.suspend' },
    ])
  })

  it('T-79-01 the next migrate run opens a new table and sets the new password', async () => {
    await db.owner.query(
      'CREATE TABLE later (id bigserial PRIMARY KEY, note text)',
    )
    const insert = `INSERT INTO later (note) VALUES ('x') RETURNING note`
    await expect(db.pool.query(insert)).rejects.toMatchObject(denied)

    const password = `it's-new`
    await setUpApiRole(db.owner, password, role)
    // The old password no longer opens a connection.
    await expect(login(db.url)).rejects.toMatchObject({ code: '28P01' })
    const url = new URL(db.url)
    url.password = encodeURIComponent(password)
    const client = await login(url.toString())
    try {
      expect((await client.query(insert)).rows).toEqual([{ note: 'x' }])
      await client.query('UPDATE later SET note = NULL')
      await client.query('DELETE FROM later')
      // The second run did not widen the audit log.
      await expect(
        client.query('DELETE FROM admin_audit_log'),
      ).rejects.toMatchObject(denied)
    } finally {
      await client.end()
    }
  })
})

async function login(connectionString: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString })
  await client.connect()
  return client
}
