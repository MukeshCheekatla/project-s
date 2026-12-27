export { isOperatorEmail, type OperatorRole } from './operator'
// NOTE: ensureOperator (a server function importing lib/auth -> db -> pg/dotenv)
// lives in ./server ONLY. Never re-export it here: this barrel is imported by
// client-reachable route code, and the DB driver crashes browser hydration.
