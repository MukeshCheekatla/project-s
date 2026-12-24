import { monthLabel, recentMonths } from "@/features/reporting"

export type MonthOption = { value: string; label: string }

const MONTH_KEY = /^\d{4}-\d{2}$/

/**
 * Options for the Interviews month filter: "All months" first, then the
 * recent months newest first. A selected month outside the recent window is
 * kept so a drill-down from another page stays visible in the control.
 */
export function buildInterviewMonthOptions(
  now: Date,
  selectedMonth: string,
  count = 12,
): MonthOption[] {
  const months = new Set(recentMonths(now, count))
  if (selectedMonth !== "all" && MONTH_KEY.test(selectedMonth)) {
    months.add(selectedMonth)
  }
  return [
    { value: "all", label: "All months" },
    ...[...months]
      .sort()
      .reverse()
      .map((month) => ({ value: month, label: monthLabel(month) })),
  ]
}
