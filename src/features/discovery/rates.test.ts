import { describe, expect, it } from 'vitest'

import { c2cHourlyToW2Salary, w2SalaryToC2cHourly } from './rates'

describe('rate conversion', () => {
  it('spreads salary over 2,080 hours with no extras', () => {
    expect(w2SalaryToC2cHourly({ annualSalary: 120000 })).toEqual({
      billableHours: 2080,
      effectiveAnnualCost: 120000,
      salaryHourly: 57.69,
      hourlyRate: 57.69,
    })
  })

  it('adds benefits and business costs and removes unpaid days', () => {
    const result = w2SalaryToC2cHourly({
      annualSalary: 120000,
      benefits: 12000,
      businessCosts: 3000,
      unpaidDaysPerYear: 25,
    })
    expect(result.billableHours).toBe(1880)
    expect(result.effectiveAnnualCost).toBe(135000)
    expect(result.hourlyRate).toBe(71.81)
  })

  it('applies a margin on top of cost', () => {
    expect(w2SalaryToC2cHourly({ annualSalary: 100000, marginPercent: 20 }).hourlyRate).toBe(57.69)
  })

  it('round-trips W2 salary to C2C rate and back', () => {
    const input = { benefits: 10000, businessCosts: 2500, unpaidDaysPerYear: 20, marginPercent: 15 }
    const hourly = w2SalaryToC2cHourly({ ...input, annualSalary: 130000 }).hourlyRate
    const back = c2cHourlyToW2Salary({ ...input, hourlyRate: hourly })
    expect(Math.abs(back.effectiveAnnualCost - 142500)).toBeLessThan(10)
    expect(back.hourlyRate).toBe(hourly)
  })

  it('rejects invalid inputs', () => {
    expect(() => w2SalaryToC2cHourly({ annualSalary: -1 })).toThrow(RangeError)
    expect(() => w2SalaryToC2cHourly({ annualSalary: 100, unpaidDaysPerYear: 260 })).toThrow(RangeError)
    expect(() => c2cHourlyToW2Salary({ hourlyRate: -5 })).toThrow(RangeError)
  })
})
