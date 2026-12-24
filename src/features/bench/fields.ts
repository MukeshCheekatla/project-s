import { and, asc, eq, ne, sql } from 'drizzle-orm'

import { db } from '../../db'
import { bench, candidate, workspace } from '../../db/schema'
import type { TeamScope } from '../teams/server'
import { TEMPLATE_FIELDS, type BenchField, type BenchRecord } from './fields-contract'

export type { BenchField, BenchRecord }
export { TEMPLATE_FIELDS }

/** Older workspaces stored their only column set on the per-user workspace row. */
async function legacyFields(userId: string): Promise<BenchField[]> {
  const [row] = await db
    .select({ candidateFields: workspace.candidateFields })
    .from(workspace)
    .where(eq(workspace.ownerId, userId))
  const fields = row?.candidateFields
  return fields && fields.length > 0 ? (fields as BenchField[]) : TEMPLATE_FIELDS
}

async function uniqueName(teamId: string, name: string, exceptId?: string) {
  const rows = await db
    .select({ id: bench.id, name: bench.name })
    .from(bench)
    .where(and(eq(bench.teamId, teamId), exceptId ? ne(bench.id, exceptId) : undefined))
  const taken = new Set(rows.map((row) => row.name.trim().toLowerCase()))
  const base = name.trim().slice(0, 60) || 'Table'
  if (!taken.has(base.toLowerCase())) return base

  let suffix = 2
  let candidateName = `${base} ${suffix}`
  while (taken.has(candidateName.toLowerCase())) candidateName = `${base} ${++suffix}`
  return candidateName
}

/** Every team always has at least one table; the first load creates a default one. */
export async function listBenchRecords(scope: TeamScope): Promise<BenchRecord[]> {
  const rows = await db
    .select()
    .from(bench)
    .where(eq(bench.teamId, scope.teamId))
    .orderBy(asc(bench.position), asc(bench.createdAt))

  if (rows.length === 0) {
    const fields = await legacyFields(scope.userId)
    const created = await createBenchRecord(scope, 'Bench', fields)
    return [created]
  }

  // Tables backfilled from candidates without a workspace row start with no columns.
  for (const row of rows) {
    if (row.fields.length === 0) {
      row.fields = TEMPLATE_FIELDS
      await db
        .update(bench)
        .set({ fields: TEMPLATE_FIELDS, updatedAt: new Date() })
        .where(eq(bench.id, row.id))
    }
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    fields: row.fields,
    position: row.position,
  }))
}

function isUniqueViolation(error: unknown): boolean {
  const candidate = error as { code?: string; cause?: { code?: string } }
  return (candidate?.cause?.code ?? candidate?.code) === '23505'
}

export async function createBenchRecord(
  scope: TeamScope,
  name: string,
  fields: BenchField[] = TEMPLATE_FIELDS,
): Promise<BenchRecord> {
  // Name and position are check-then-insert: concurrent creates can collide
  // on the unique (teamId, name) index. Retry with a fresh name/position
  // instead of leaking a raw Postgres 23505 to the caller.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const cleanName = await uniqueName(scope.teamId, name)
    const [highest] = await db
      .select({ position: sql<number | null>`max(${bench.position})` })
      .from(bench)
      .where(eq(bench.teamId, scope.teamId))
    try {
      const [row] = await db
        .insert(bench)
        .values({
          id: crypto.randomUUID(),
          teamId: scope.teamId,
          createdById: scope.userId,
          name: cleanName,
          fields,
          position: (highest?.position ?? -1) + 1,
        })
        .returning()
      return { id: row.id, name: row.name, fields: row.fields, position: row.position }
    } catch (error) {
      if (attempt === 4 || !isUniqueViolation(error)) throw error
    }
  }
  throw new Error('Could not create the table; please retry')
}

export async function getBenchRecord(
  scope: TeamScope,
  benchId: string,
): Promise<BenchRecord | null> {
  const [row] = await db
    .select()
    .from(bench)
    .where(and(eq(bench.teamId, scope.teamId), eq(bench.id, benchId)))
  if (!row) return null
  return { id: row.id, name: row.name, fields: row.fields, position: row.position }
}

export async function getBenchFields(scope: TeamScope, benchId: string): Promise<BenchField[]> {
  const record = await getBenchRecord(scope, benchId)
  if (!record) throw new Error('Table not found')
  return record.fields
}

export async function saveBenchFieldsRecord(
  scope: TeamScope,
  benchId: string,
  fields: BenchField[],
) {
  const [row] = await db
    .update(bench)
    .set({ fields, updatedAt: new Date() })
    .where(and(eq(bench.teamId, scope.teamId), eq(bench.id, benchId)))
    .returning({ id: bench.id, fields: bench.fields })
  if (!row) throw new Error('Table not found')
  return row.fields
}

export async function renameBenchRecord(scope: TeamScope, benchId: string, name: string) {
  const cleanName = await uniqueName(scope.teamId, name, benchId)
  const [row] = await db
    .update(bench)
    .set({ name: cleanName, updatedAt: new Date() })
    .where(and(eq(bench.teamId, scope.teamId), eq(bench.id, benchId)))
    .returning({ id: bench.id, name: bench.name })
  if (!row) throw new Error('Table not found')
  return row
}

export async function deleteBenchRecord(scope: TeamScope, benchId: string) {
  const rows = await db
    .select({ id: bench.id })
    .from(bench)
    .where(eq(bench.teamId, scope.teamId))
  if (rows.length <= 1) throw new Error('Keep at least one table.')
  if (!rows.some((row) => row.id === benchId)) throw new Error('Table not found')

  // candidate.benchId cascade-deletes with the bench: refuse to delete a
  // table that still holds consultants instead of silently wiping them.
  const [occupancy] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(candidate)
    .where(and(eq(candidate.benchId, benchId), eq(candidate.teamId, scope.teamId)))
  if ((occupancy?.count ?? 0) > 0) {
    throw new Error('Move its consultants off this table before deleting it.')
  }

  await db.delete(bench).where(and(eq(bench.teamId, scope.teamId), eq(bench.id, benchId)))
  return { deleted: true }
}
