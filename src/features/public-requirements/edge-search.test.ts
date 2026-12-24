import { describe, expect, it } from "vitest"

import type { PublicRequirement } from "@/api/public"
import {
  isPlainPublicQuery,
  isPublicEdgeSearchPilotEnabled,
  publicRequirementIndexSignature,
  searchPublicRequirementsWithEdge,
} from "./edge-search"

function row(partial: Partial<PublicRequirement>): PublicRequirement {
  return {
    id: "1",
    title: "Java Developer",
    skills: ["Java", "Spring"],
    workMode: "remote",
    employmentType: "c2c",
    rateUsd: 85,
    experienceMin: 5,
    experienceMax: null,
    description: "Spring Boot services on AWS",
    location: "Austin, TX",
    expiresAt: null,
    publishedAt: "2026-12-01",
    slug: null,
    workAuthorization: null,
    postedBy: null,
    postedByCompany: null,
    ...partial,
  }
}

const ROWS: PublicRequirement[] = [
  row({}),
  row({
    id: "2",
    title: "React Developer",
    skills: ["React", "TypeScript"],
    workMode: "hybrid",
    rateUsd: 90,
    description: "Product UI with React",
    location: "Dallas, TX",
    publishedAt: "2026-12-02",
  }),
  row({
    id: "3",
    title: "Data Analyst",
    skills: ["SQL", "Python"],
    workMode: "onsite",
    rateUsd: 75,
    description: "Reports and dashboards",
    location: "Remote",
    publishedAt: "2026-12-03",
  }),
]

describe("public edge-search pilot flag", () => {
  it("is off unless explicitly enabled", () => {
    expect(isPublicEdgeSearchPilotEnabled({})).toBe(false)
    expect(isPublicEdgeSearchPilotEnabled({ PROJECTS_PUBLIC_EDGE_SEARCH: "0" })).toBe(false)
    expect(isPublicEdgeSearchPilotEnabled({ PROJECTS_PUBLIC_EDGE_SEARCH: "1" })).toBe(true)
    expect(isPublicEdgeSearchPilotEnabled({ PROJECTS_PUBLIC_EDGE_SEARCH: "true" })).toBe(true)
  })
})

describe("plain public query gate", () => {
  it("accepts terms and quoted phrases", () => {
    expect(isPlainPublicQuery("java developer")).toBe(true)
    expect(isPlainPublicQuery('"java developer"')).toBe(true)
  })

  it("falls back for Project S boolean syntax", () => {
    expect(isPlainPublicQuery("java OR spring")).toBe(false)
    expect(isPlainPublicQuery("spring NOT kafka")).toBe(false)
    expect(isPlainPublicQuery("java*")).toBe(false)
    expect(isPlainPublicQuery("(java OR spring)")).toBe(false)
    expect(isPlainPublicQuery("")).toBe(false)
  })
})

describe("searchPublicRequirementsWithEdge", () => {
  it("ranks matching titles first and maps back to source rows", async () => {
    const result = await searchPublicRequirementsWithEdge(ROWS, "react typescript", {
      type: "all",
      mode: "all",
    })
    expect(result.rows[0]?.id).toBe("2")
    expect(result.total).toBeGreaterThan(0)
    expect(result.rows[0]).toBe(ROWS[1])
  })

  it("applies work-mode filters inside the index", async () => {
    const result = await searchPublicRequirementsWithEdge(ROWS, "developer", {
      type: "all",
      mode: "remote",
    })
    expect(result.rows.map((r) => r.id)).toEqual(["1"])
  })

  it("matches the posting company name in the query", async () => {
    const rows = [
      row({
        id: "9",
        title: "Data Analyst",
        postedByCompany: { name: "Acme Staffing", websiteUrl: null, linkedinUrl: null },
      }),
    ]
    const result = await searchPublicRequirementsWithEdge(rows, "Acme", {
      type: "all",
      mode: "all",
    })
    expect(result.rows.map((r) => r.id)).toContain("9")
  })

  it("changes signature when projected content changes", () => {
    const changed = ROWS.map((r) =>
      r.id === "1" ? { ...r, title: "Senior Java Developer" } : r,
    )
    expect(publicRequirementIndexSignature(changed)).not.toBe(
      publicRequirementIndexSignature(ROWS),
    )
  })
})
