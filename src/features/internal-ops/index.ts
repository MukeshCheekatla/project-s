export type { CompanySummary } from './service'
// NOTE: service operations and server functions live in ./server ONLY. Never
// re-export values here: this barrel is imported by client-reachable route
// code, and ./service pulls in the DB driver (pg/dotenv), which crashes
// browser hydration (ReferenceError: process is not defined). Type-only
// re-exports are erased at build time and stay safe.
