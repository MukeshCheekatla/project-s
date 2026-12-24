import { createServerFn } from '@tanstack/react-start'
import { assertTeamCanWrite } from '@/features/billing/server'
import { z } from 'zod'
import { requireTeamContext } from '@/features/teams/context'
import {
  createBenchRecord,
  deleteBenchRecord,
  listBenchRecords,
  renameBenchRecord,
  saveBenchFieldsRecord,
  type BenchField,
} from './server'

const fieldSchema = z.object({
  key: z.string().min(1),
  label: z.string().trim().min(1).max(60),
  type: z.enum(['text', 'number', 'dropdown']),
  options: z.array(z.string().trim().min(1)).max(50),
  hidden: z.boolean(),
})

const emptyInput = z.object({}).default({})

export const listBenches = createServerFn({ method: 'GET' })
  .validator((input: unknown) => emptyInput.parse(input ?? {}))
  .handler(async () => {
    const context = await requireTeamContext()
    return listBenchRecords(context)
  })

export const createBench = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.object({ name: z.string().trim().min(1).max(60) }).parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return createBenchRecord(context, data.name)
  })

export const renameBench = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(60) }).parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return renameBenchRecord(context, data.id, data.name)
  })

export const deleteBench = createServerFn({ method: 'POST' })
  .validator((input: unknown) => z.object({ id: z.string().min(1) }).parse(input))
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return deleteBenchRecord(context, data.id)
  })

export const saveBenchFields = createServerFn({ method: 'POST' })
  .validator((input: unknown) =>
    z
      .object({
        benchId: z.string().min(1),
        fields: z.array(fieldSchema).min(1).max(60),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const context = await requireTeamContext()
    await assertTeamCanWrite(context)
    return saveBenchFieldsRecord(context, data.benchId, data.fields as BenchField[])
  })
