import { describe, expect, it } from "vitest"

import { parseTalentScope, publicFiltersFromSearch, publicSortFromSearch } from "./-candidates-scope-helpers"

describe("parseTalentScope", () => {
  it("reads the exact public token as public scope", () => {
    expect(parseTalentScope("public")).toBe("public")
  })

  it("defaults everything else to the team scope", () => {
    for (const value of ["team", "", undefined, null, "PUBLIC", "all", 1, {}]) {
      expect(parseTalentScope(value)).toBe("team")
    }
  })
})

describe("publicSortFromSearch", () => {
  it("passes supported public orderings through", () => {
    expect(publicSortFromSearch("rateUsd.asc")).toBe("rateUsd.asc")
    expect(publicSortFromSearch("rateUsd.desc")).toBe("rateUsd.desc")
    expect(publicSortFromSearch("experienceYears.desc")).toBe("experienceYears.desc")
    expect(publicSortFromSearch("updatedAt.desc")).toBe("updatedAt.desc")
  })

  it("falls back to recency for team-only or unknown sorts", () => {
    expect(publicSortFromSearch("fullName.asc")).toBe("updatedAt.desc")
    expect(publicSortFromSearch("bogus")).toBe("updatedAt.desc")
  })
})

describe("publicFiltersFromSearch", () => {
  const base = { q: "java", mode: "any", visa: "H1B", state: "GA", city: "Atlanta", sort: "rateUsd.asc", page: 2, pageSize: 50 }

  it("maps page filters onto the public listing shape", () => {
    expect(publicFiltersFromSearch(base)).toEqual({
      q: "java",
      skills: "",
      mode: "all",
      visa: "H1B",
      state: "GA",
      city: "Atlanta",
      minRate: "",
      sort: "rateUsd.asc",
      page: 2,
      pageSize: 50,
    })
  })

  it("passes a concrete work mode through and falls back to all for unknown modes", () => {
    expect(publicFiltersFromSearch({ ...base, mode: "remote" }).mode).toBe("remote")
    expect(publicFiltersFromSearch({ ...base, mode: "hybrid" }).mode).toBe("hybrid")
    expect(publicFiltersFromSearch({ ...base, mode: "bogus" }).mode).toBe("all")
  })
})
