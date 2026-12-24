import { describe, expect, it } from "vitest"
import { buildCandidateKeywordText, countKeywords, parseKeywordTerms } from "./keyword-count"
import { countResumeKeywordsSchema } from "./functions"

describe("parseKeywordTerms", () => {
  it("splits lines/commas/semicolons, trims, drops empties and dedupes case-insensitively", () => {
    expect(parseKeywordTerms("Java, spring\nJAVA; Kafka, ,\n")).toEqual(["Java", "spring", "Kafka"])
  })

  it("strips surrounding quotes", () => {
    expect(parseKeywordTerms('"spring boot", \'kafka\'')).toEqual(["spring boot", "kafka"])
  })
})

describe("countKeywords", () => {
  it("counts case-insensitive occurrences including phrases", () => {
    const text = "Java developer with Spring Boot. spring experience, JAVA."
    expect(countKeywords(text, ["java", "spring", "spring boot", "missing"])).toEqual([
      { keyword: "java", count: 2 },
      { keyword: "spring", count: 2 },
      { keyword: "spring boot", count: 1 },
      { keyword: "missing", count: 0 },
    ])
  })

  it("dedupes terms and skips blanks", () => {
    expect(countKeywords("Java java", ["Java", "JAVA", " "])).toEqual([{ keyword: "Java", count: 2 }])
  })
})

describe("buildCandidateKeywordText", () => {
  it("joins profile fields, skills, custom fields and resume text", () => {
    const text = buildCandidateKeywordText({
      fullName: "Ada Lovelace",
      title: "Java Developer",
      skills: ["Java", "Spring"],
      location: null,
      workAuthorization: "GC",
      notes: "  ",
      customFields: { summary: "Backend systems" },
      resumeText: "Full resume text",
    })
    expect(text).toContain("Ada Lovelace")
    expect(text).toContain("Spring")
    expect(text).toContain("Backend systems")
    expect(text).toContain("Full resume text")
  })
})

describe("countResumeKeywordsSchema", () => {
  it("accepts a valid payload", () => {
    expect(countResumeKeywordsSchema.parse({ candidateId: "c1", keywords: ["java"] }).candidateId).toBe("c1")
  })

  it("rejects forged tenancy fields", () => {
    expect(() => countResumeKeywordsSchema.parse({ candidateId: "c1", keywords: ["java"], teamId: "t1" })).toThrow()
  })

  it("rejects an empty keyword list", () => {
    expect(() => countResumeKeywordsSchema.parse({ candidateId: "c1", keywords: [] })).toThrow()
  })
})