import { describe, expect, it } from "vitest"

import { getRequirementContact } from "./-requirement-contact"

/**
 * Contact block shows name, company (plain text) and email only.
 * LinkedIn and website values are never turned into links.
 */
describe("getRequirementContact", () => {
  it("reports no contact when both objects are null", () => {
    const contact = getRequirementContact(null, null)

    expect(contact).toEqual({
      name: null,
      company: null,
      email: null,
      hasContact: false,
    })
  })

  it("keeps name/company/email and drops LinkedIn + website", () => {
    const contact = getRequirementContact(
      {
        name: "  Jane Doe  ",
        email: " jane@example.com ",
        linkedinUrl: "https://www.linkedin.com/in/jane",
      },
      {
        name: " Acme Staffing ",
        websiteUrl: "https://acme.example.com",
        linkedinUrl: "https://www.linkedin.com/company/acme",
      },
    )

    expect(contact).toEqual({
      name: "Jane Doe",
      company: "Acme Staffing",
      email: "jane@example.com",
      hasContact: true,
    })
  })

  it("omits missing and whitespace-only values", () => {
    const contact = getRequirementContact(
      { name: "", email: null, linkedinUrl: "   " },
      { name: null, websiteUrl: "", linkedinUrl: null },
    )

    expect(contact.hasContact).toBe(false)
    expect(contact.email).toBeNull()
  })

  it("keeps name only when email is missing", () => {
    const contact = getRequirementContact(
      { name: "John Roe", email: null, linkedinUrl: null },
      { name: null, websiteUrl: "https://example.org", linkedinUrl: null },
    )

    expect(contact.name).toBe("John Roe")
    expect(contact.company).toBeNull()
    expect(contact.email).toBeNull()
    expect(contact.hasContact).toBe(true)
  })
})
