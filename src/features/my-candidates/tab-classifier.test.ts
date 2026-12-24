import { describe, expect, it } from "vitest"

import { classifyTab } from "./tab-classifier"

describe("classifyTab", () => {
  it("empty and pivot tabs are skipped with high confidence", () => {
    expect(classifyTab({ name: "Sheet14", headers: [], rowCount: 0 }).destination).toBe("skip")
    expect(classifyTab({ name: "Pivot Table 1", headers: ["Sum of Rate"], rowCount: 9 }).destination).toBe("skip")
  })

  it("monthly submissions tabs (name + chain headers) go to submissions", () => {
    const tab = classifyTab({
      name: "Oct Submissions-2026",
      headers: ["SNo", "Date", "Chain", "Candidate Name", "Technology", "Vendor Company", "Client", "Rate"],
      rowCount: 161,
    })
    expect(tab.destination).toBe("submissions")
    expect(tab.confidence).toBe("high")
  })

  it("bench tab goes to bench only with bench columns", () => {
    const tab = classifyTab({
      name: "Active Bench list",
      headers: ["Name", "Skills", "Visa", "Rate", "Experience"],
      rowCount: 11,
    })
    expect(tab.destination).toBe("bench")
  })

  it("interview tabs are detected and routed to interviews", () => {
    const tab = classifyTab({
      name: "NOV Interviews- 2026",
      headers: ["Date of Interview", "Consultant Name", "Technical Screening/Tests", "Client"],
      rowCount: 3,
    })
    expect(tab.destination).toBe("interviews")
    expect(tab.reason).toContain("Interview")
  })

  it("unknown tabs default to skip with low confidence, never bench", () => {
    const tab = classifyTab({ name: "Misc", headers: ["Foo", "Bar"], rowCount: 5 })
    expect(tab.destination).toBe("skip")
    expect(tab.confidence).toBe("low")
  })

  it("ambiguous submissions+bench headers ask the user (skip, low)", () => {
    const tab = classifyTab({
      name: "Combined",
      headers: ["Chain", "Candidate Name", "Client", "Skills", "Rate"],
      rowCount: 20,
    })
    expect(tab.destination).toBe("skip")
    expect(tab.confidence).toBe("low")
  })
})
