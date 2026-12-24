import { and, desc, eq, getTableColumns } from 'drizzle-orm'

import { db } from '../../db'
import { client, clientExportTemplate, submission } from '../../db/schema'
import { appendActivity } from '../activity/server'
import { appendEvent } from '../provenance/server'
import { exportTemplateSet } from '../provenance'
import type { TeamScope } from '../teams/server'

/** Columns a client export may contain. Internal ids and provenance stay out. */
export const CLIENT_EXPORT_COLUMNS = [
  'candidateName',
  'technology',
  'recipient',
  'rateUsd',
  'location',
  'vendorCompany',
  'implementationPartner',
  'clientName',
  'status',
  'submittedAt',
  'feedback',
  'note',
] as const

export type ClientExportColumn = (typeof CLIENT_EXPORT_COLUMNS)[number]

export type ClientExportTemplateInput = {
  clientId: string
  columns: ClientExportColumn[]
}

async function assertClient(scope: TeamScope, clientId: string) {
  const [row] = await db
    .select({ id: client.id, name: client.name })
    .from(client)
    .where(and(eq(client.id, clientId), eq(client.teamId, scope.teamId)))
    .limit(1)
  if (!row) throw new Error('Client not found for this team')
  return row
}

export async function setClientExportTemplateRecord(
  scope: TeamScope,
  input: ClientExportTemplateInput,
) {
  await assertClient(scope, input.clientId)
  const columns = [...new Set(input.columns)]
  if (columns.length === 0) throw new Error('At least one export column is required')
  const unknownColumns = columns.filter(
    (column) => !(CLIENT_EXPORT_COLUMNS as readonly string[]).includes(column),
  )
  if (unknownColumns.length > 0) {
    throw new Error('Unknown export columns: ' + unknownColumns.join(', '))
  }

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(clientExportTemplate)
      .values({
        id: crypto.randomUUID(),
        teamId: scope.teamId,
        clientId: input.clientId,
        columns,
      })
      .onConflictDoUpdate({
        target: [clientExportTemplate.teamId, clientExportTemplate.clientId],
        set: { columns },
      })
      .returning()

    await appendEvent(
      scope,
      exportTemplateSet({ clientId: input.clientId, templateId: row.id, columns }),
      tx,
    )

    return row
  })
}

export type ClientExportRow = Record<string, string | number | null>

/**
 * Project the team's submissions for one client through its saved column order.
 * When no template exists, the default column set is used. Only the named columns
 * leave the service.
 */
export async function exportClientSubmissions(
  scope: TeamScope,
  input: { clientId: string; limit?: number },
) {
  const target = await assertClient(scope, input.clientId)
  const [template] = await db
    .select()
    .from(clientExportTemplate)
    .where(
      and(
        eq(clientExportTemplate.teamId, scope.teamId),
        eq(clientExportTemplate.clientId, input.clientId),
      ),
    )
    .limit(1)

  const columns: ClientExportColumn[] = (template?.columns?.length
    ? (template.columns as ClientExportColumn[])
    : [...CLIENT_EXPORT_COLUMNS]
  ).filter((column): column is ClientExportColumn =>
    (CLIENT_EXPORT_COLUMNS as readonly string[]).includes(column),
  )

  const rows = await db
    .select(getTableColumns(submission))
    .from(submission)
    .where(and(eq(submission.teamId, scope.teamId), eq(submission.clientName, target.name)))
    .orderBy(desc(submission.submittedAt))
    .limit(Math.min(Math.max(input.limit ?? 500, 1), 1000))

  // Data egress leaves an audit row in the team activity feed.
  await appendActivity(scope, {
    kind: 'export',
    summary: 'Exported ' + rows.length + ' submission(s) for ' + target.name,
    metadata: { clientId: input.clientId, rowCount: rows.length },
  })

  return {
    client: target.name,
    columns,
    rows: rows.map((row) => {
      const projected: ClientExportRow = {}
      for (const column of columns) {
        const value = row[column]
        projected[column] = value instanceof Date ? value.toISOString() : (value ?? null)
      }
      return projected
    }),
  }
}
