import { and, eq, sql } from 'drizzle-orm'

import { db } from '../../db'
import { candidate, submission, teamMember, user } from '../../db/schema'
import { appendEvent } from '../provenance/server'
import { submissionSheetUpdated } from '../provenance'
import { parseRate } from '@/features/bench'
import type { TeamScope } from '../teams/server'
import { benchProfileFieldsIn } from './consultant-fields'
import type { SubmissionSheetPatch } from './types'

/** A single edited cell in the sheet view. Empty strings clear a column. */
export async function updateSubmissionSheetRecord(
  scope: TeamScope,
  id: string,
  patch: SubmissionSheetPatch,
) {
  const [current] = await db
    .select()
    .from(submission)
    .where(and(eq(submission.id, id), eq(submission.teamId, scope.teamId)))
  if (!current) throw new Error('Submission not found for this team')

  // Profile columns belong to the Bench module. Outside rows have no Bench link and
  // keep the values recorded when they were entered.
  if (current.candidateId && benchProfileFieldsIn(patch).length > 0) {
    throw new Error('Consultant details are edited on the Bench page')
  }

  const set: Partial<typeof submission.$inferInsert> = { updatedAt: new Date() }

  if (patch.submittedAt) set.submittedAt = patch.submittedAt
  if (patch.chain) set.chain = patch.chain
  if (patch.technology !== undefined) set.technology = patch.technology || null
  if (patch.recruiterName !== undefined) {
    set.recruiterName = patch.recruiterName || null
    // Typed recruiter names link to the team account when they match one.
    if (patch.recruiterName.trim()) {
      const [member] = await db
        .select({ userId: teamMember.userId })
        .from(teamMember)
        .innerJoin(user, eq(user.id, teamMember.userId))
        .where(
          and(
            eq(teamMember.teamId, scope.teamId),
            sql`lower(trim(${user.name})) = ${patch.recruiterName.trim().toLowerCase()}`,
          ),
        )
        .limit(1)
      set.recruiterId = member?.userId ?? null
    } else {
      set.recruiterId = null
    }
  }
  if (patch.vendorCompany !== undefined) set.vendorCompany = patch.vendorCompany || null
  if (patch.implementationPartner !== undefined) {
    set.implementationPartner = patch.implementationPartner || null
  }
  if (patch.clientName !== undefined) set.clientName = patch.clientName || null
  if (patch.location !== undefined) set.location = patch.location || null
  if (patch.feedback !== undefined) set.feedback = patch.feedback || null
  if (patch.recipient !== undefined && patch.recipient.trim()) set.recipient = patch.recipient.trim()

  if (patch.rate !== undefined) {
    const text = patch.rate.trim()
    set.rateUsd = parseRate(text)
    // Keep the original rate text: "$80/hr on C2C" carries the contract type the number loses.
    set.rateNote = text || null
  }

  if (patch.candidateName !== undefined) {
    const name = patch.candidateName.trim()
    if (!name) throw new Error('Consultant name cannot be empty')
    const [match] = await db
      .select({ id: candidate.id })
      .from(candidate)
      .where(
        and(
          eq(candidate.teamId, scope.teamId),
          sql`lower(trim(${candidate.fullName})) = ${name.toLowerCase()}`,
        ),
      )
      .limit(1)
    set.candidateName = name
    set.candidateId = match?.id ?? null
  }

  const recipientSource = {
    clientName: patch.clientName ?? current.clientName,
    implementationPartner: patch.implementationPartner ?? current.implementationPartner,
    vendorCompany: patch.vendorCompany ?? current.vendorCompany,
  }
  if (
    patch.clientName !== undefined ||
    patch.implementationPartner !== undefined ||
    patch.vendorCompany !== undefined
  ) {
    set.recipient =
      recipientSource.clientName ||
      recipientSource.implementationPartner ||
      recipientSource.vendorCompany ||
      current.recipient
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(submission)
      .set(set)
      .where(and(eq(submission.id, id), eq(submission.teamId, scope.teamId)))
      .returning()

    await appendEvent(
      scope,
      submissionSheetUpdated({ submissionId: id, values: patch }),
      tx,
    )

    return updated
  })
}
