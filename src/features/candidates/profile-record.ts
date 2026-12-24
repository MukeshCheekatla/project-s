import { getBenchRecord } from '@/features/bench/server'
import { listInterviewRecords } from '@/features/interviews/server'
import { listSubmissionRecords } from '@/features/submissions/server'
import type { TeamScope } from '@/features/teams/server'
import type { CandidateProfileRecord } from './profile'
import { getCandidateRecord, listConsultantVersionRecords } from './service'

export type CandidateProfileResult = CandidateProfileRecord | { status: 'not-found' }

/**
 * The permanent profile for one consultant. Team scoping happens in each
 * owning module's operation: the candidate must belong to the caller's team,
 * and submissions/interviews are read through their own entry points.
 */
export async function getCandidateProfileRecord(
  scope: TeamScope,
  id: string,
): Promise<CandidateProfileResult> {
  const row = await getCandidateRecord(scope, id)
  if (!row) return { status: 'not-found' }

  const [bench, versionRows, submissionRows, interviewRows] = await Promise.all([
    getBenchRecord(scope, row.benchId),
    listConsultantVersionRecords(scope, row.id),
    listSubmissionRecords(scope, { q: '', candidateId: row.id, status: 'all' }),
    listInterviewRecords(scope, { q: '', status: 'all', round: 'all', candidateId: row.id }),
  ])

  const versions = versionRows.map((version) => ({
    version: version.version,
    source: version.source,
    resumeSha256: version.resumeSha256,
    createdAt: version.createdAt.toISOString(),
    isCurrent: version.version === row.version,
  }))
  // Only the version the identity row points at is "current"; no invented v1.
  const current = versionRows.find((version) => version.version === row.version) ?? null

  return {
    status: 'ok',
    candidate: {
      id: row.id,
      fullName: row.fullName,
      firstName: row.firstName,
      lastName: row.lastName,
      title: row.title,
      location: row.location,
      availability: row.availability,
      experienceYears: row.experienceYears,
      skills: row.skills,
      workAuthorization: row.workAuthorization,
      rateUsd: row.rateUsd,
      companyName: row.companyName,
      workMode: row.workMode,
      linkedinUrl: row.linkedinUrl,
      email: row.email,
      phone: row.phone,
      notes: row.notes,
      customFields: row.customFields,
      version: row.version,
      relocateTo: row.relocateTo,
      anywhereUs: row.anywhereUs,
      remoteOnly: row.remoteOnly,
      assignedToId: row.assignedToId,
      assigneeName: row.assigneeName,
      publicVisibleAt: row.publicVisibleAt?.toISOString() ?? null,
      claimedById: row.claimedById,
      claimLinkActive: Boolean(
        row.claimTokenHash && row.claimTokenExpiresAt && row.claimTokenExpiresAt.getTime() > Date.now(),
      ),
      benchId: row.benchId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    },
    bench: bench ? { id: bench.id, name: bench.name, fields: bench.fields } : null,
    versions,
    currentResumeText: current?.payload?.resumeText ?? null,
    submissions: submissionRows.map((submission) => ({
      id: submission.id,
      status: submission.status,
      submittedAt: submission.submittedAt.toISOString(),
      requirementId: submission.requirementId,
      requirementTitle: submission.requirementTitle,
      requirementClientName: submission.requirementClientName,
      recipient: submission.recipient,
      vendorCompany: submission.vendorCompany,
      implementationPartner: submission.implementationPartner,
      clientName: submission.clientName,
      rateUsd: submission.rateUsd,
      rateNote: submission.rateNote,
    })),
    interviews: interviewRows.map((interview) => ({
      id: interview.id,
      round: interview.round,
      status: interview.status,
      scheduledAt: interview.scheduledAt.toISOString(),
      clientName: interview.clientName,
      vendorCompany: interview.vendorCompany,
      technology: interview.technology,
      durationMinutes: interview.durationMinutes,
    })),
  }
}