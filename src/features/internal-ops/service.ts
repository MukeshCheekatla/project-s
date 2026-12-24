import { asc, eq, sql } from 'drizzle-orm'

import { db } from '../../db'
import { team, user } from '../../db/schema'

export type CompanySummary = {
  id: string
  name: string
  domain: string | null
  websiteUrl: string | null
  linkedinUrl: string | null
  status: 'pending' | 'verified' | 'suspended'
  createdById: string
  createdAt: Date
  memberCount: number
}

/** List all companies for the operator console. */
export async function listCompanies(): Promise<CompanySummary[]> {
  const rows = await db
    .select({
      id: team.id,
      name: team.name,
      domain: team.domain,
      websiteUrl: team.websiteUrl,
      linkedinUrl: team.linkedinUrl,
      status: team.status,
      createdById: team.createdById,
      createdAt: team.createdAt,
      memberCount: sql<number>`(select count(*) from "teamMember" where "teamMember"."teamId" = "team"."id")`,
    })
    .from(team)
    .orderBy(asc(team.createdAt))

  return rows.map((row) => ({ ...row, memberCount: Number(row.memberCount) }))
}

/** Approve a pending company: set status to verified. */
export async function approveCompany(input: { companyId: string; note?: string }) {
  const [row] = await db
    .update(team)
    .set({ status: 'verified', updatedAt: new Date() })
    .where(eq(team.id, input.companyId))
    .returning({ id: team.id })

  if (!row) throw new Error('Company not found')

  return { id: row.id, status: 'verified' as const }
}

/** Suspend a company: set status to suspended. */
export async function suspendCompany(input: { companyId: string; note?: string }) {
  const [row] = await db
    .update(team)
    .set({ status: 'suspended', updatedAt: new Date() })
    .where(eq(team.id, input.companyId))
    .returning({ id: team.id })

  if (!row) throw new Error('Company not found')

  return { id: row.id, status: 'suspended' as const }
}

/** Restore a suspended company: set status to verified. */
export async function restoreCompany(input: { companyId: string; note?: string }) {
  const [row] = await db
    .update(team)
    .set({ status: 'verified', updatedAt: new Date() })
    .where(eq(team.id, input.companyId))
    .returning({ id: team.id })

  if (!row) throw new Error('Company not found')

  return { id: row.id, status: 'verified' as const }
}

/** List all users for the operator console. */
export async function listUsers() {
  return db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      createdAt: user.createdAt,
    })
    .from(user)
    .orderBy(asc(user.createdAt))
}
