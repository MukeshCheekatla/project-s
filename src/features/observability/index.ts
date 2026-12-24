// NOTE: service exports (listMetricRecords, recordMetricEvents, METRIC_KINDS, ...)
// live in ./server ONLY. Never re-export them here: this barrel is imported by
// client-reachable code (discovery/functions), and ./service pulls in the DB
// driver (pg/dotenv), which crashes browser hydration — the client-bundle
// guard (scripts/check-client-bundle.mjs) fails on the leak. Type-only
// re-exports are erased at build time and stay safe.
export type { MetricInput, MetricKind } from './service'
