import { useState, type FormEvent, type ReactNode } from "react"
import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { TriangleAlert } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/wrappers/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Dialog, DialogCloseButton } from "@/components/wrappers/dialog"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"
import { SelectField } from "@/components/wrappers/select"
import { toast } from "@/components/wrappers/toast"
import { AVAILABILITY_VALUES } from "@/contracts/availability"
import {
  availabilityLabel,
  formatExperience,
  formatProfileDate,
  formatRate,
  workModeLabel,
} from "@/features/candidates"
import {
  getMyProfileFn,
  listMyApplicationsFn,
  updateMyProfileFn,
} from "@/features/seeker/functions"
import { PUBLIC_LIST_SEARCH } from "@/features/public-requirements"
import { parseSkillsCsv, type MyProfile } from "@/features/seeker"
import { SignOutButton } from "@/features/shell"

const NOT_ON_FILE = "Not on file"

export const Route = createFileRoute("/_public/my-profile")({
  loader: async () => {
    const [me, applications] = await Promise.all([
      getMyProfileFn().catch(() => ({ signedIn: false as const, profile: null })),
      listMyApplicationsFn().catch(() => ({ items: [] })),
    ])
    return { signedIn: me.signedIn, profile: me.profile, applications: applications.items }
  },
  head: () => ({
    meta: [{ title: "My profile | Project S" }],
  }),
  component: MyProfilePage,
})

function MyProfilePage() {
  const { profile, signedIn, applications } = Route.useLoaderData()
  const router = useRouter()

  if (!profile) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-16">
        <Card>
          <CardHeader className="items-center text-center">
            <CardTitle>
              {signedIn ? "No consultant profile for this account" : "Sign in to view your profile"}
            </CardTitle>
            <CardDescription>
              {signedIn
                ? "This account has no consultant profile. Sign in with a consultant account, or use the employer workspace."
                : "Sign in with your consultant account, or create one in under a minute."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {signedIn ? (
              <SignOutButton variant="outline" className="h-9 w-full" redirectTo="/login" />
            ) : (
              <div className="flex flex-col gap-2">
                <Button asChild className="w-full">
                  <Link to="/login" search={{ returnTo: "/my-profile" }}>
                    Log in
                  </Link>
                </Button>
                <Button asChild variant="outline" className="w-full">
                  <Link to="/register">Create consultant account</Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-12">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{profile.fullName}</h1>
          <p className="text-sm text-muted-foreground">
            {profile.title}
            <span aria-hidden> · </span>
            {profile.location ?? "Location not on file"}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <Badge variant="secondary">{availabilityLabel(profile.availability)}</Badge>
          <EditProfileButton profile={profile} onSaved={() => router.invalidate()} />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Fact label="Experience" value={formatExperience(profile.experienceYears) ?? NOT_ON_FILE} />
            <Fact label="Rate" value={formatRate(profile.rateUsd) ?? NOT_ON_FILE} />
            <Fact label="Work authorization" value={profile.workAuthorization ?? NOT_ON_FILE} />
            <Fact label="Work mode" value={workModeLabel(profile.workMode)} />
            <Fact label="Location" value={profile.location ?? NOT_ON_FILE} />
            <Fact label="Last updated" value={formatProfileDate(profile.updatedAt) ?? NOT_ON_FILE} />
          </dl>
        </CardContent>
      </Card>

      {profile.skills.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Skills</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {profile.skills.map((skill) => (
                <Badge key={skill} variant="secondary">
                  {skill}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Contact</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4">
            <Fact label="Email" value={profile.email ?? NOT_ON_FILE} />
            <Fact label="Phone" value={profile.phone ?? NOT_ON_FILE} />
            <Fact
              label="LinkedIn"
              value={
                profile.linkedinUrl ? (
                  <a
                    href={profile.linkedinUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all text-primary underline underline-offset-4"
                  >
                    {profile.linkedinUrl}
                  </a>
                ) : (
                  NOT_ON_FILE
                )
              }
            />
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Jobs you applied to</CardTitle>
          <CardDescription>Applications you sent with Apply now.</CardDescription>
        </CardHeader>
        <CardContent>
          {applications.length === 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">No applications yet.</p>
              <div>
                <Button asChild variant="outline" size="sm">
                  <Link to="/jobs" search={PUBLIC_LIST_SEARCH}>Browse open jobs</Link>
                </Button>
              </div>
            </div>
          ) : (
            <ul className="flex flex-col divide-y">
              {applications.map((application) => (
                <li key={application.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 flex-col gap-1">
                    {application.slug ? (
                      <Link
                        to="/jobs/$slug"
                        params={{ slug: application.slug }}
                        className="text-sm font-medium hover:underline"
                      >
                        {application.title}
                      </Link>
                    ) : (
                      <span className="text-sm font-medium">{application.title}</span>
                    )}
                    {application.note ? (
                      <span className="text-sm break-words text-muted-foreground">{application.note}</span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge variant="secondary">{application.status}</Badge>
                    <span className="text-xs text-muted-foreground">
                      {formatProfileDate(application.appliedAt) ?? ""}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <SignOutButton variant="outline" redirectTo="/login" />
      </div>
    </div>
  )
}

function EditProfileButton({
  profile,
  onSaved,
}: {
  profile: MyProfile
  onSaved: () => Promise<void> | void
}) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState(profile.title)
  const [skillsCsv, setSkillsCsv] = useState(profile.skills.join(", "))
  const [location, setLocation] = useState(profile.location ?? "")
  const [workAuthorization, setWorkAuthorization] = useState(profile.workAuthorization ?? "")
  const [experience, setExperience] = useState(
    profile.experienceYears != null ? String(profile.experienceYears) : "",
  )
  const [rate, setRate] = useState(profile.rateUsd != null ? String(profile.rateUsd) : "")
  const [availability, setAvailability] = useState(profile.availability)
  const [workMode, setWorkMode] = useState(profile.workMode ?? "")
  const [phone, setPhone] = useState(profile.phone ?? "")
  const [linkedinUrl, setLinkedinUrl] = useState(profile.linkedinUrl ?? "")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  function openDialog() {
    setTitle(profile.title)
    setSkillsCsv(profile.skills.join(", "))
    setLocation(profile.location ?? "")
    setWorkAuthorization(profile.workAuthorization ?? "")
    setExperience(profile.experienceYears != null ? String(profile.experienceYears) : "")
    setRate(profile.rateUsd != null ? String(profile.rateUsd) : "")
    setAvailability(profile.availability)
    setWorkMode(profile.workMode ?? "")
    setPhone(profile.phone ?? "")
    setLinkedinUrl(profile.linkedinUrl ?? "")
    setError(null)
    setOpen(true)
  }

  function parseOptionalInteger(value: string, label: string): number | null {
    const trimmed = value.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new Error(label + " must be a whole number")
    }
    return parsed
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setPending(true)
    try {
      const experienceYears = parseOptionalInteger(experience, "Experience")
      const rateUsd = parseOptionalInteger(rate, "Rate")
      await updateMyProfileFn({
        data: {
          title,
          skills: parseSkillsCsv(skillsCsv),
          location,
          workAuthorization,
          experienceYears,
          rateUsd,
          availability: availability as (typeof AVAILABILITY_VALUES)[number],
          workMode: (workMode || null) as "onsite" | "remote" | "hybrid" | null,
          phone,
          linkedinUrl,
        },
      })
      toast.success("Profile updated")
      setOpen(false)
      await onSaved()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save your profile"
      setError(message)
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={openDialog}>
        Edit profile
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Edit profile"
        description="Employers see these details when you apply to their jobs."
      >
        <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="profile-title">Job title</Label>
            <Input id="profile-title" name="title" autoComplete="organization-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="profile-skills">Skills (comma separated)</Label>
            <Input
              id="profile-skills"
              name="skills"
              autoComplete="off"
              value={skillsCsv}
              onChange={(e) => setSkillsCsv(e.target.value)}
              placeholder="e.g. Java, Spring Boot, AWS"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="profile-location">Location</Label>
              <Input id="profile-location" name="location" autoComplete="address-level2" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Dallas, TX" />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="profile-auth">Work authorization</Label>
              <Input id="profile-auth" name="workAuthorization" autoComplete="off" value={workAuthorization} onChange={(e) => setWorkAuthorization(e.target.value)} placeholder="e.g. H1B, GC, US Citizen" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="profile-experience">Experience (years)</Label>
              <Input id="profile-experience" name="experienceYears" type="number" inputMode="numeric" min="0" max="60" value={experience} onChange={(e) => setExperience(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="profile-rate">Rate (USD/hr)</Label>
              <Input id="profile-rate" name="rateUsd" type="number" inputMode="numeric" min="0" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label="Availability"
              name="profile-availability"
              value={availability}
              options={AVAILABILITY_VALUES.map((value) => ({
                value,
                label: availabilityLabel(value),
              }))}
              onValueChange={(value) => setAvailability(value ?? "available")}
            />
            <SelectField
              label="Work mode"
              name="profile-work-mode"
              value={workMode || null}
              placeholder="Not specified"
              options={[
                { value: "onsite", label: "Onsite" },
                { value: "remote", label: "Remote" },
                { value: "hybrid", label: "Hybrid" },
              ]}
              onValueChange={(value) => setWorkMode(value ?? "")}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="profile-phone">Phone</Label>
              <Input id="profile-phone" name="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="profile-linkedin">LinkedIn URL</Label>
              <Input id="profile-linkedin" name="linkedinUrl" type="url" inputMode="url" autoComplete="url" value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} placeholder="https://www.linkedin.com/in/you" />
            </div>
          </div>
          {error ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>Could not save your profile</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogCloseButton>Cancel</DialogCloseButton>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  )
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium break-words">{value}</dd>
    </div>
  )
}
