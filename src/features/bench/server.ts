/**
 * Server-only entry point for bench table operations. The pure interface in
 * index.ts stays client-safe; anything that touches the database goes through
 * here (or the server functions in functions.ts).
 */
export {
  createBenchRecord,
  deleteBenchRecord,
  getBenchFields,
  getBenchRecord,
  listBenchRecords,
  renameBenchRecord,
  saveBenchFieldsRecord,
  TEMPLATE_FIELDS,
  type BenchField,
  type BenchRecord,
} from './fields'
