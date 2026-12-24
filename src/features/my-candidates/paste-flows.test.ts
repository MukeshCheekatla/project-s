import { describe, expect, it } from "vitest"

import { parsePastedConsultant } from "./paste-parse"

describe("paste resume (simple text only)", () => {
  it("reads name/title/skills/location/visa/rate/experience from plain text", () => {
    const draft = parsePastedConsultant(
      "Sara Chen\nSenior Python Developer\nAustin, TX | H1B | $95/hr\n8 years experience. Skills: Python, Django, PostgreSQL, AWS.",
    )
    expect(draft.fullName).toBe("Sara Chen")
    expect(draft.title).toContain("Python")
    expect(draft.skills).toEqual(expect.arrayContaining(["Python", "Django", "PostgreSQL", "AWS"]))
    expect(draft.location).toContain("Austin")
    expect(draft.workAuthorization).toContain("H1B")
    expect(draft.rateUsd).toBe(95)
    expect(draft.experienceYears).toBe(8)
  })

  it("parses each pasted hotlist block independently", () => {
    const blocks = [
      "Omar Farouk\nDevOps Engineer\nHouston, TX | GC | $110/hr\n6 years experience. Skills: AWS, Kubernetes, Terraform.",
      "Lena Park\nQA Engineer\nRemote | USC | $70/hr\n5 years experience. Skills: Selenium, Playwright, API testing.",
    ]
    const drafts = blocks.map((b) => parsePastedConsultant(b))
    expect(drafts.map((d) => d.fullName)).toEqual(["Omar Farouk", "Lena Park"])
    expect(drafts[0].rateUsd).toBe(110)
    expect(drafts[1].skills).toEqual(expect.arrayContaining(["Selenium"]))
  })
})

describe("parsePastedConsultant labelled skills", () => {
  it("keeps non-dictionary skills from a labelled list without duplicating dictionary hits", () => {
    const draft = parsePastedConsultant(
      "Alex Kim\nQA Engineer\nSkills: Selenium, Playwright, API testing\n5 years experience.",
    )
    expect(draft.skills).toEqual(expect.arrayContaining(["Selenium", "Playwright", "API testing"]))
    expect(draft.skills.filter((skill) => skill.toLowerCase() === "selenium")).toHaveLength(1)
  })

  it("reads labelled skills on CRLF lines and bullet separators", () => {
    const draft = parsePastedConsultant(
      "Maya Rao\nData Engineer\r\nTechnical Skills: Airflow • dbt • Snowflake\n7 years experience.",
    )
    expect(draft.skills).toEqual(expect.arrayContaining(["Airflow", "dbt", "Snowflake"]))
  })

  it("extracts a canonical LinkedIn URL and strips query noise", () => {
    const draft = parsePastedConsultant(
      "Sara Chen\nSenior Python Developer\nLinkedIn: https://www.linkedin.com/in/Sara-Chen/?utm_source=hotlist\nSkills: Python.",
    )
    expect(draft.linkedinUrl).toBe("https://www.linkedin.com/in/sara-chen")
  })

  it("accepts bare hosts and www/m/country subdomains", () => {
    expect(
      parsePastedConsultant("Omar Farouk\nDevOps Engineer\nlinkedin.com/in/omar-farouk\nSkills: AWS.").linkedinUrl,
    ).toBe("https://www.linkedin.com/in/omar-farouk")
    expect(
      parsePastedConsultant("Lena Park\nQA Engineer\nhttps://m.linkedin.com/in/lena-park/\nSkills: Selenium.").linkedinUrl,
    ).toBe("https://www.linkedin.com/in/lena-park")
    expect(
      parsePastedConsultant("Priya Nair\nData Engineer\nhttps://in.linkedin.com/in/priya-nair\nSkills: Airflow.").linkedinUrl,
    ).toBe("https://www.linkedin.com/in/priya-nair")
  })

  it("skips company pages and invalid slugs, first valid /in/ URL wins", () => {
    const draft = parsePastedConsultant(
      "Real Person\nEngineer\nhttps://www.linkedin.com/company/acme https://www.linkedin.com/in/john.doe https://www.linkedin.com/in/real-person.\nSkills: Java.",
    )
    expect(draft.linkedinUrl).toBe("https://www.linkedin.com/in/real-person")
  })

  it("returns an empty LinkedIn URL when the text has none", () => {
    const draft = parsePastedConsultant("Sam Lee\nJava developer with 6 years.")
    expect(draft.linkedinUrl).toBe("")
  })

  it("extracts a normalized email and a digits-normalized phone", () => {
    const draft = parsePastedConsultant(
      "Sara Chen\nSenior Python Developer\nEmail: Sara.Chen@Example.COM\nPhone: +1 (512) 555-0147\nSkills: Python.",
    )
    expect(draft.email).toBe("sara.chen@example.com")
    expect(draft.phone).toBe("5125550147")
  })

  it("accepts dashed and dotted US phone formats", () => {
    expect(parsePastedConsultant("Omar Farouk\nDevOps\nCall me at 713-555-0199 anytime.").phone).toBe("7135550199")
    expect(parsePastedConsultant("Lena Park\nQA\nMobile: 212.555.0147").phone).toBe("2125550147")
  })

  it("returns empty email/phone when the text has none, and ignores rates/years/zips as phones", () => {
    const draft = parsePastedConsultant(
      "Sam Lee\nJava developer with 6 years.\nAustin, TX 78701 | $95/hr | 2024-2025",
    )
    expect(draft.email).toBe("")
    expect(draft.phone).toBe("")
  })

  it("leaves fields alone when there is no labelled skills line", () => {
    const draft = parsePastedConsultant("Sam Lee\nJava developer with 6 years.", {
      fullName: "Sam Lee",
    })
    expect(draft.fullName).toBe("Sam Lee")
    expect(draft.skills).toContain("Java")
    expect(draft.rateUsd).toBeNull()
  })
})
