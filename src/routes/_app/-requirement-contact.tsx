import * as React from "react"
import { Mail } from "lucide-react"

import { Button } from "@/components/wrappers/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/wrappers/separator"
import { cn } from "@/components/ui/utils"

/** Shapes published with a public requirement; null means not published. */
export type ContactPerson = {
  name: string | null
  email: string | null
  linkedinUrl: string | null
} | null | undefined

export type ContactCompany = {
  name: string | null
  websiteUrl: string | null
  linkedinUrl: string | null
} | null | undefined

export type RequirementContact = {
  name: string | null
  company: string | null
  email: string | null
  hasContact: boolean
}

function clean(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text.length > 0 ? text : null
}

/**
 * Pure projection of the published contact details. Only name, company and
 * email are shown; LinkedIn and website values are never rendered.
 */
export function getRequirementContact(
  postedBy: ContactPerson,
  postedByCompany: ContactCompany,
): RequirementContact {
  const name = clean(postedBy?.name)
  const company = clean(postedByCompany?.name)
  const email = clean(postedBy?.email)

  return {
    name,
    company,
    email,
    hasContact: !!(name || company || email),
  }
}

/**
 * Compact contact block. The card variant is used in the detail page and row
 * dialog, the inline variant in the pinned requirement row where space is tight.
 */
export function RequirementContactBlock({
  contact,
  variant = "card",
  className,
}: {
  contact: RequirementContact
  variant?: "card" | "inline"
  className?: string
}) {
  const identity = [contact.name, contact.company].filter(Boolean).join(" · ")

  if (variant === "inline") {
    return (
      <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground", className)}>
        {identity ? <span className="font-medium text-foreground">{identity}</span> : null}
        {contact.email ? (
          <a className="min-w-0 break-all underline-offset-4 hover:underline" href={"mailto:" + contact.email}>
            {contact.email}
          </a>
        ) : null}
        {!contact.hasContact ? <span>No contact details published</span> : null}
      </div>
    )
  }

  return (
    <Card className={cn("w-full", className)}>
      <CardContent>
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold">Contact</p>
            {identity ? <p className="text-sm text-muted-foreground">{identity}</p> : null}
          </div>
          {identity && contact.email ? <Separator /> : null}
          {contact.email ? (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm" className="max-w-full whitespace-normal">
                <a href={"mailto:" + contact.email}>
                  <Mail data-icon="inline-start" />
                  <span className="min-w-0 break-all">{contact.email}</span>
                </a>
              </Button>
            </div>
          ) : contact.hasContact ? null : (
            <p className="text-sm text-muted-foreground">No contact details published</p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
