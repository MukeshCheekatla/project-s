export {
  BooleanQueryError,
  evaluateBooleanQuery,
  matchesBooleanQuery,
  parseBooleanQuery,
  type BooleanQueryNode,
} from './boolean-query'
export {
  COMPENSATION_OPTIONS,
  EDUCATION_BUCKETS,
  EDUCATION_KEYWORDS,
  EXPERIENCE_LEVELS,
  EXPERIENCE_YEAR_RANGES,
  JOB_CATEGORY_KEYWORDS,
  JOB_CATEGORY_MAJOR_GROUPS,
  JOB_TYPE_BUCKETS,
  JOB_TYPE_EMPLOYMENT_TYPE,
  JOB_TYPE_KEYWORDS,
  POSTED_DAYS,
  ROLE_TITLE_KEYWORDS,
  SECURITY_CLEARANCE_BUCKETS,
  SECURITY_CLEARANCE_KEYWORDS,
  TRAVEL_KEYWORDS,
  WORK_AUTHORIZATION_LABELS,
  WORK_TYPE_BUCKETS,
  WORK_TYPE_WORK_MODE,
  compensationMinRate,
  matchesEducation,
  matchesExperienceLevel,
  matchesJobType,
  matchesSecurityClearance,
  matchesWorkType,
  postedDays,
  visaSearchTerms,
  type CompensationBucket,
  type EducationBucket,
  type ExperienceLevel,
  type JobCategoryMajorGroup,
  type JobTypeBucket,
  type SecurityClearanceBucket,
  type WorkTypeBucket,
} from './matching'
export {
  findDuplicateJobs,
  findSimilarJobs,
  jobSimilarity,
  locationCompatible,
  normalizeTokens,
  rankCandidates,
  scoreCandidateForJob,
  visaMatches,
  workModeCompatible,
  type CandidateMatch,
  type ConsultantProfile,
  type DuplicateGroup,
  type JobMatch,
  type JobProfile,
  type MatchScore,
} from './matching'
export { c2cHourlyToW2Salary, w2SalaryToC2cHourly, type RateBreakdown, type RateInput } from './rates'
// NOTE: service exports (getJobRecord, searchJobRecords, ...) live in ./server
// ONLY. Never re-export them here: this barrel is imported by client-reachable
// code, and ./service pulls in the DB driver (pg/dotenv), which crashes
// browser hydration — the client-bundle guard
// (scripts/check-client-bundle.mjs) fails on the leak. Type-only re-exports
// are erased at build time and stay safe.
export type {
  CityOption,
  ConsultantSearchItem,
  JobSearchItem,
  ResumeRequirementMatch,
  SearchFilters,
  SearchPage,
} from './service'
export { US_STATES, parseLocation, stateCode, type WorkMode } from './values'
export {
  decodeCursor,
  encodeCursor,
  keysetCondition,
  requiredSkillTokens,
  skillTokenOverlap,
  tokenContainsCount,
} from './sql-search'
