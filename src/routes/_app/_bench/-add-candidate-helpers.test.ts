import { describe, expect, it } from "vitest"

import {
  formFieldsFromParsedResume,
  type AddCandidateFormFields,
  type ParsedResumeDraft,
} from "./-add-candidate-helpers"

function blankForm(): AddCandidateFormFields {
  return {
    firstName: "",
    lastName: "",
    title: "",
    skillsCsv: "",
    location: "",
    workAuthorization: "",
    rateUsd: "",
    experienceYears: "",
    availability: "available",
    linkedinUrl: "",
  }
}

function draft(partial: Partial<ParsedResumeDraft> = {}): ParsedResumeDraft {
  return {
    fullName: "Jane Doe",
    title: "Senior Java Developer",
    skills: ["Java", "Spring Boot"],
    location: "Atlanta, GA",
    workAuthorization: "H1B",
    experienceYears: 9,
    rateUsd: 80,
    availability: "available",
    linkedinUrl: "https://www.linkedin.com/in/jane-doe",
    ...partial,
  }
}

describe("formFieldsFromParsedResume", () => {
  it("maps a full parsed resume into form fields", () => {
    expect(formFieldsFromParsedResume(draft(), blankForm())).toEqual({
      firstName: "Jane",
      lastName: "Doe",
      title: "Senior Java Developer",
      skillsCsv: "Java, Spring Boot",
      location: "Atlanta, GA",
      workAuthorization: "H1B",
      rateUsd: "80",
      experienceYears: "9",
      availability: "available",
      linkedinUrl: "https://www.linkedin.com/in/jane-doe",
    })
  })

  it("keeps missing fields blank, never \"undefined\"", () => {
    const parsed = draft({
      fullName: "",
      title: "",
      skills: [],
      location: null,
      workAuthorization: null,
      experienceYears: null,
      rateUsd: null,
      linkedinUrl: "",
    })
    const result = formFieldsFromParsedResume(parsed, blankForm())
    expect(result).toEqual(blankForm())
    expect(Object.values(result)).not.toContain("undefined")
  })

  it("does not wipe fields the user already typed when the resume lacks them", () => {
    const current: AddCandidateFormFields = {
      ...blankForm(),
      firstName: "Typed",
      lastName: "Person",
      title: "Typed title",
      skillsCsv: "Go",
      location: "Austin, TX",
      workAuthorization: "GC",
      rateUsd: "70",
      experienceYears: "5",
      availability: "on_hold",
      linkedinUrl: "https://www.linkedin.com/in/typed-person",
    }
    const parsed = draft({
      fullName: "  ",
      title: "   ",
      skills: [],
      location: null,
      workAuthorization: null,
      experienceYears: null,
      rateUsd: null,
      availability: "not-a-real-availability",
      linkedinUrl: null,
    })
    expect(formFieldsFromParsedResume(parsed, current)).toEqual(current)
  })

  it("splits a one-word name into first name only and keeps the last name", () => {
    const current = { ...blankForm(), lastName: "Existing" }
    const result = formFieldsFromParsedResume(draft({ fullName: "Madonna" }), current)
    expect(result.firstName).toBe("Madonna")
    expect(result.lastName).toBe("Existing")
  })

  it("joins skills as the comma-separated value the form expects, skipping blanks", () => {
    const result = formFieldsFromParsedResume(
      draft({ skills: [" Java ", "", "Spring Boot", "  "] }),
      blankForm(),
    )
    expect(result.skillsCsv).toBe("Java, Spring Boot")
  })

  it("applies a recognised availability and ignores an unrecognised one", () => {
    expect(formFieldsFromParsedResume(draft({ availability: "on_project" }), blankForm()).availability).toBe(
      "on_project",
    )
    expect(
      formFieldsFromParsedResume(draft({ availability: "busy" }), { ...blankForm(), availability: "on_hold" })
        .availability,
    ).toBe("on_hold")
  })
})
