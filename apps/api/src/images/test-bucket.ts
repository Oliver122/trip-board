import { URL } from 'node:url'

// The MinIO bucket of an API test. Worktrees share one MinIO, so a worktree
// whose database is not `tripboard` (step 66) gets its own bucket: the name
// ends in the database name, like scripts/req/env.mjs isStepBucket expects.
export function testBucket(
  name: string,
  databaseUrl = process.env.DATABASE_URL,
): string {
  let database = ''
  try {
    database = decodeURIComponent(new URL(databaseUrl ?? '').pathname.slice(1))
  } catch {
    // No usable URL: the shared name.
  }
  if (database === '' || database === 'tripboard') return name
  const suffix = database.replaceAll('_', '-').toLowerCase()
  // Bucket names have at most 63 characters; the suffix is what tells them apart.
  return `${name.slice(0, Math.max(0, 62 - suffix.length))}-${suffix}`.slice(
    -63,
  )
}
