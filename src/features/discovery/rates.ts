/**
 * W2 salary <-> C2C hourly conversion. A C2C rate is cost-based: annual salary,
 * employer-paid benefits and business costs are spread over the hours that can
 * actually be billed, then an optional margin is applied.
 */

export type RateInput = {
  annualSalary: number
  benefits?: number
  businessCosts?: number
  unpaidDaysPerYear?: number
  hoursPerWeek?: number
  weeksPerYear?: number
  marginPercent?: number
}

export type RateBreakdown = {
  billableHours: number
  effectiveAnnualCost: number
  salaryHourly: number
  hourlyRate: number
}

const HOURS_PER_DAY = 8

function normalize(input: RateInput) {
  const values = {
    annualSalary: input.annualSalary,
    benefits: input.benefits ?? 0,
    businessCosts: input.businessCosts ?? 0,
    unpaidDaysPerYear: input.unpaidDaysPerYear ?? 0,
    hoursPerWeek: input.hoursPerWeek ?? 40,
    weeksPerYear: input.weeksPerYear ?? 52,
    marginPercent: input.marginPercent ?? 0,
  }
  for (const [key, value] of Object.entries(values)) {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(key + ' must be a non-negative finite number')
    }
  }
  const billableHours =
    values.hoursPerWeek * values.weeksPerYear - values.unpaidDaysPerYear * HOURS_PER_DAY
  if (billableHours <= 0) throw new RangeError('billable hours must be greater than zero')
  return { ...values, billableHours }
}

function roundCents(value: number) {
  return Math.round(value * 100) / 100
}

/** Convert an annual W2 salary into a billable C2C hourly rate. */
export function w2SalaryToC2cHourly(input: RateInput): RateBreakdown {
  const values = normalize(input)
  const effectiveAnnualCost = values.annualSalary + values.benefits + values.businessCosts
  const base = effectiveAnnualCost / values.billableHours
  return {
    billableHours: values.billableHours,
    effectiveAnnualCost,
    salaryHourly: roundCents(values.annualSalary / (values.hoursPerWeek * values.weeksPerYear)),
    hourlyRate: roundCents(base * (1 + values.marginPercent / 100)),
  }
}

/** Convert a C2C hourly rate back to the W2 salary it would need to match. */
export function c2cHourlyToW2Salary(
  input: Omit<RateInput, 'annualSalary'> & { hourlyRate: number },
): RateBreakdown {
  const { hourlyRate, ...rest } = input
  if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
    throw new RangeError('hourlyRate must be a non-negative finite number')
  }
  const values = normalize({ ...rest, annualSalary: 0 })
  const multiplier = 1 + values.marginPercent / 100
  const annualSalary = Math.max(
    0,
    Math.round((hourlyRate * values.billableHours) / multiplier - values.benefits - values.businessCosts),
  )
  return w2SalaryToC2cHourly({ ...rest, annualSalary })
}
