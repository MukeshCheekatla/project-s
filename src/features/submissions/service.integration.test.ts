import { existsSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { and, eq, isNotNull } from 'drizzle-orm'
import { db } from '../../db'
import { bench, submission, team, teamMember, user } from '../../db/schema'
import { assignCandidateRecord, createCandidateRecord, listCandidateRecords } from '../candidates/server'
import { createInterviewRecord, listInterviewRecords } from '../interviews/service'
import {
  createSubmissionRecord,
  deleteSubmissionRecords,
  exportSubmissionsWorkbook,
  importSubmissionWorkbook,
  listDuplicateWarnings,
  listSubmissionMonths,
  listSubmissionRecords,
  previewSubmissionImport,
  updateSubmissionSheetRecord,
  updateSubmissionStatusRecord,
} from './service'
import type { TeamScope } from '../teams/server'

const ownerId = crypto.randomUUID()
const teammateId = crypto.randomUUID()
const outsiderId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const otherTeamId = crypto.randomUUID()
const benchId = crypto.randomUUID()

const owner: TeamScope = { teamId, userId: ownerId, role: 'admin' }
const teammate: TeamScope = { teamId, userId: teammateId, role: 'member' }
const outsider: TeamScope = { teamId: otherTeamId, userId: outsiderId, role: 'admin' }

beforeAll(async () => {
  await db.insert(user).values([
    { id: ownerId, name: 'Amruth', email: `owner-${ownerId}@example.test` },
    { id: teammateId, name: 'Aravind', email: `mate-${teammateId}@example.test` },
    { id: outsiderId, name: 'Outsider', email: `out-${outsiderId}@example.test` },
  ])
  await db.insert(team).values([
    { id: teamId, name: 'Sadup bench', createdById: ownerId },
    { id: otherTeamId, name: 'Other bench', createdById: outsiderId },
  ])
  await db.insert(teamMember).values([
    { teamId, userId: ownerId, role: 'admin', isDefault: true },
    { teamId, userId: teammateId, role: 'member', isDefault: true },
    { teamId: otherTeamId, userId: outsiderId, role: 'admin', isDefault: true },
  ])
  await db.insert(bench).values({
    id: benchId,
    teamId,
    createdById: ownerId,
    name: 'Bench',
    fields: [],
  })
})

afterAll(async () => {
  await db.delete(user).where(eq(user.id, ownerId))
  await db.delete(user).where(eq(user.id, teammateId))
  await db.delete(user).where(eq(user.id, outsiderId))
})

async function makeConsultant(label: string) {
  return createCandidateRecord(owner, benchId, {
    fullName: `${label} ${ownerId.slice(0, 6)}`,
    title: 'Data Engineer',
    skills: ['SQL'],
  })
}

describe('team consultant ownership', () => {
  it('shows a teammate the consultant and who it is assigned to', async () => {
    const created = await makeConsultant('Venkatesh')

    const forTeammate = await listCandidateRecords(teammate, null, {
      q: '',
      availability: 'all',
    })
    const row = forTeammate.find((item) => item.id === created.id)

    expect(row).toBeDefined()
    expect(row?.assignedToId).toBe(ownerId)
    expect(row?.assigneeName).toBe('Amruth')
    expect(
      await listCandidateRecords(outsider, null, { q: '', availability: 'all' }),
    ).toHaveLength(0)
  })

  it('reassigns a consultant to a teammate and refuses a non-member', async () => {
    const created = await makeConsultant('Dinesh')

    await expect(assignCandidateRecord(owner, created.id, outsiderId)).rejects.toThrow(/member/i)
    await assignCandidateRecord(owner, created.id, teammateId)

    const rows = await listCandidateRecords(owner, null, { q: '', availability: 'all' })
    const row = rows.find((item) => item.id === created.id)
    expect(row?.assigneeName).toBe('Aravind')

    const mine = await listCandidateRecords(teammate, null, {
      q: '',
      availability: 'all',
      assignedTo: 'me',
    })
    expect(mine.some((item) => item.id === created.id)).toBe(true)
  })
})

describe('shared submission sheet', () => {
  it('records a historical row with no consent and shows it to every teammate', async () => {
    const consultant = await makeConsultant('Sridhar')

    const row = await createSubmissionRecord(teammate, {
      candidateId: consultant.id,
      recipient: 'Vdart',
      recruiterId: teammateId,
      chain: 'client_imp_v',
      technology: 'Java Lead',
      vendorCompany: 'Vdart',
      implementationPartner: 'TCS',
      clientName: 'Optum',
      rateUsd: 70,
      rateNote: '$70/hr on C2C',
      location: 'Remote',
      feedback: 'Submitted',
      submittedAt: new Date('2026-11-02T00:00:00Z'),
    })

    expect(row.consentEventId).toBeNull()
    expect(row.candidateName).toBe(consultant.fullName)
    expect(row.recruiterName).toBe('Aravind')

    const ownerView = await listSubmissionRecords(owner, { q: '', status: 'all' })
    const mateView = await listSubmissionRecords(teammate, { q: '', status: 'all' })
    expect(ownerView.some((item) => item.id === row.id)).toBe(true)
    expect(mateView.some((item) => item.id === row.id)).toBe(true)

    const outsiderView = await listSubmissionRecords(outsider, { q: '', status: 'all' })
    expect(outsiderView).toHaveLength(0)
  })

  it('accepts an outside submission that has no bench consultant', async () => {
    const row = await createSubmissionRecord(owner, {
      candidateName: 'Deepak',
      recipient: 'ionictek',
      rateUsd: 65,
      location: 'Minneapolis MN',
      feedback: 'Schedule screening call',
    })

    expect(row.candidateId).toBeNull()
    expect(row.candidateName).toBe('Deepak')
  })

  it('keeps repeat submissions and flags them instead of rejecting', async () => {
    const consultant = await makeConsultant('Venkatesh')

    for (const day of ['2026-11-03', '2026-11-10']) {
      await createSubmissionRecord(owner, {
        candidateId: consultant.id,
        recipient: 'Diverslynx',
        recruiterId: ownerId,
        submittedAt: new Date(`${day}T00:00:00Z`),
      })
    }

    const rows = await db.select().from(submission).where(eq(submission.candidateId, consultant.id))
    expect(rows).toHaveLength(2)

    const warnings = await listDuplicateWarnings(owner)
    expect(warnings.some((warning) => warning.candidateId === consultant.id)).toBe(true)
  })

  it('removes selected submissions only from the caller team', async () => {
    const consultant = await makeConsultant('Removed')
    const first = await createSubmissionRecord(owner, {
      candidateId: consultant.id,
      recipient: 'Remove Target A',
    })
    const second = await createSubmissionRecord(owner, {
      candidateId: consultant.id,
      recipient: 'Remove Target B',
    })
    const foreign = await createSubmissionRecord(outsider, {
      candidateName: 'Foreign Consultant',
      recipient: 'Foreign Target',
    })

    const result = await deleteSubmissionRecords(owner, [first.id, second.id, second.id, foreign.id])
    expect(result).toEqual({ deleted: 2, ids: expect.arrayContaining([first.id, second.id]) })
    expect(result.ids).not.toContain(foreign.id)

    const remaining = await db.select({ id: submission.id }).from(submission).where(eq(submission.id, foreign.id))
    expect(remaining).toHaveLength(1)
  })

  it('enforces legal status transitions inside the team', async () => {
    const consultant = await makeConsultant('Chandra')
    const row = await createSubmissionRecord(owner, {
      candidateId: consultant.id,
      recipient: 'Wipro',
      recruiterId: teammateId,
    })

    await expect(updateSubmissionStatusRecord(owner, row.id, 'placed')).rejects.toThrow(
      /transition/i,
    )
    const updated = await updateSubmissionStatusRecord(teammate, row.id, 'reviewing')
    expect(updated.status).toBe('reviewing')
  })
})

// The archived source workbook is not committed with the repo; skip when absent.
const submissionsWorkbookPath = new URL(
  '../../../docs/archive/source-data/Submissions sheet.xlsx',
  import.meta.url,
)
const hasSubmissionsWorkbook = existsSync(submissionsWorkbookPath)

describe.skipIf(!hasSubmissionsWorkbook)('sheet migration', () => {
  const workbookBase64 = hasSubmissionsWorkbook
    ? readFileSync(submissionsWorkbookPath).toString('base64')
    : ''

  it('imports real month tabs once and skips them on a second upload', async () => {
    const preview = await previewSubmissionImport(owner, workbookBase64)
    const november = preview.sheets.find((sheet) => sheet.name === 'Nov Submissions-2026')
    expect(november?.isSubmission).toBe(true)
    expect(november!.newRows).toBeGreaterThan(20)

    const first = await importSubmissionWorkbook(owner, workbookBase64, [
      'Nov Submissions-2026',
      'out side submission',
    ])
    expect(first.imported).toBeGreaterThan(20)
    expect(first.months).toContain('2026-11')

    const second = await importSubmissionWorkbook(owner, workbookBase64, [
      'Nov Submissions-2026',
      'out side submission',
    ])
    expect(second.imported).toBe(0)
    expect(second.duplicates).toBe(first.imported)

    const importedRows = await db
      .select({ id: submission.id })
      .from(submission)
      .where(and(eq(submission.teamId, teamId), isNotNull(submission.importKey)))
    expect(importedRows).toHaveLength(first.imported)

    const months = await listSubmissionMonths(owner)
    expect(months.some((entry) => entry.month === '2026-11')).toBe(true)
  }, 60_000)

  it('filters by month and exports the same view back to Excel', async () => {
    const november = await listSubmissionRecords(owner, {
      q: '',
      status: 'all',
      month: '2026-11',
      limit: 10_000,
    })
    expect(november.length).toBeGreaterThan(0)
    expect(november.every((row) => row.submittedAt.getUTCMonth() === 10)).toBe(true)

    const file = await exportSubmissionsWorkbook(owner, { q: '', status: 'all', month: '2026-11' })
    expect(file.count).toBe(november.length)
    const workbook = XLSX.read(file.base64, { type: 'base64' })
    const sheet = workbook.Sheets[workbook.SheetNames[0]!]!
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as string[][]
    expect(rows[0]).toContain('Candidate Name')
    expect(rows).toHaveLength(november.length + 1)
  })

  it('edits one sheet cell and re-links a typed name to the bench', async () => {
    const consultant = await createCandidateRecord(owner, benchId, {
      fullName: 'Sachin',
      title: 'AI Engineer',
      skills: ['AI'],
    })
    const [imported] = await listSubmissionRecords(owner, {
      q: 'Sachin',
      status: 'all',
      month: '2026-11',
    })
    expect(imported).toBeDefined()

    const updated = await updateSubmissionSheetRecord(owner, imported!.id, {
      rate: '$80/hr on C2C',
      feedback: 'Client asked for a call',
      clientName: 'Turing',
      candidateName: 'Sachin',
    })

    expect(updated.rateUsd).toBe(80)
    expect(updated.rateNote).toBe('$80/hr on C2C')
    expect(updated.feedback).toBe('Client asked for a call')
    expect(updated.recipient).toBe('Turing')
    expect(updated.candidateId).toBe(consultant.id)
  })
})

describe('interviews', () => {
  it('links an interview round to the submission and lists it for the team', async () => {
    const consultant = await makeConsultant('Subba')
    const row = await createSubmissionRecord(owner, {
      candidateId: consultant.id,
      recipient: 'Quantum World',
      recruiterId: teammateId,
    })

    const interview = await createInterviewRecord(teammate, {
      candidateId: consultant.id,
      submissionId: row.id,
      salesPersonId: teammateId,
      salesPersonName: 'Aravind',
      scheduledAt: new Date('2026-11-24T15:00:00Z'),
      round: 'l1',
      status: 'pending_feedback',
      durationMinutes: 45,
      vendorCompany: 'Quantum World',
      implementationPartner: 'Cognizant',
      clientName: 'Capital One',
      feedback: 'Waiting for feedback.',
    })

    expect(interview.candidateName).toBe(consultant.fullName)

    const visible = await listInterviewRecords(owner, { q: '', status: 'all', round: 'all' })
    expect(visible.some((item) => item.id === interview.id)).toBe(true)

    const hidden = await listInterviewRecords(outsider, { q: '', status: 'all', round: 'all' })
    expect(hidden).toHaveLength(0)
  })
})
