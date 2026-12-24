import { describe, expect, it } from "vitest"

import { consultantProfileFromResumeText } from "./paste-parse"

describe("consultantProfileFromResumeText", () => {
  it("projects a labelled resume into a scoring profile", () => {
    const profile = consultantProfileFromResumeText(
      [
        "Jane Doe",
        "Senior Java Developer",
        "Location: Atlanta, GA",
        "Visa: H1B",
        "Rate: $80/hr",
        "Experience: 9 years",
        "Skills: Java, Spring Boot, Kafka, Django",
      ].join("\n"),
    )
    expect(profile.title).toContain("Java")
    expect(profile.skills).toEqual(expect.arrayContaining(["Java", "Spring Boot", "Django"]))
    expect(profile.location).toBe("Atlanta, GA")
    expect(profile.workAuthorization).toBe("H1B")
    expect(profile.experienceYears).toBe(9)
    expect(profile.rateUsd).toBe(80)
    expect(profile.workMode).toBeNull()
  })

  it("does not require a name line", () => {
    const profile = consultantProfileFromResumeText(
      "PROFESSIONAL SUMMARY\nJava developer with 6 years.\nSkills: Java, Python",
    )
    expect(profile.skills).toEqual(expect.arrayContaining(["Java", "Python"]))
    expect(profile.experienceYears).toBe(6)
  })

  it("rejects empty text", () => {
    expect(() => consultantProfileFromResumeText("   ")).toThrow()
  })
})
