# Project S

Project S controls nothing about RTR/submissions/placements; it's one
shared C2C workspace: bench side drops spreadsheets/Drive, TR side
posts/uploads/searches/connects here. We cannot change how firms do RTR,
submissions or placements.

## Language

### People and tenancy

**Team**:
The tenancy boundary. Every bench, consultant, requirement, consent, submission and activity record belongs to exactly one Team.
_Avoid_: company, workspace, account

**Company**:
An external organization a **Team** deals with — a client company, a vendor, a staffing partner. A Company is never the tenant.
_Avoid_: team

**Client**:
The hiring organization named on a **Requirement** or **Submission** — the end customer the work is for.
_Avoid_: company (when you mean any external organization)

**Employer**:
The only account type in Project S. One employer (a Team) posts **Requirements**, uploads its **Hotlist**, searches talent and tracks the pipeline under one subscription. There is no separate Bench account or Recruiter account.
_Avoid_: bench account, recruiter account, product role (for the account)

**Desk**:
What a person inside an **Employer** works on — Bench Sales or Technical Recruiting. A desk is a label on the person (set by invite), never a separate product, login, landing page or subscription. Every member can use the whole workspace; null desk = works every desk.
_Avoid_: persona, product role (as an account/product choice)

**BSR** (bench sales recruiter):
The person on the Bench Sales **Desk** who markets a Team's **Consultants** and submits them, with **Consent**, to requirements.

**TR** (technical recruiter):
The person on the Technical Recruiting **Desk** who owns **Requirements** and receives **Submissions** for them.

**Recruiter**:
A Team member credited with a **Submission**. The role on the record, not the BSR/TR product choice.
_Avoid_: using it for a Team security role (those are owner, admin, member)

### Work records

**Consultant**:
The professional at the center of the workspace. A permanent profile whose resume arrives as immutable versions.
_Avoid_: candidate, resource

**Bench**:
A named table of **Consultants** a Team maintains, with its own columns.
_Avoid_: roster

**Hotlist**:
The marketable subset of the **Bench** prepared to broadcast to vendor contacts.

**Requirement**:
A circulating open role, captured from a JD and versioned immutably. Published/public-facing name is "Job" (routes `/jobs`, `/jobs/<slug>`); internal domain term, DB table, MCP tools and wire fields keep "Requirement" for compat.
_Avoid_: job, posting (in internal/domain/code contexts; the JD is the source document; the Requirement is the record)

**Submission**:
One event recording that a **Consultant** was sent for a **Requirement** to a recipient. The same pair may be submitted more than once over time.
The actual submission travels **by email only** — email and its confirmation
are the system of record, untouched by Project S or any other app. Project S
records/tracks that event (bench tracks their side, TR tracks theirs); it never
sends or replaces the emailed submission.

**Interview**:
One interview round attached to a **Submission**.

**Placement**:
A **Submission** that became a contract, with its commercial terms.

### Consent and trust

**Consent**:
Information a team records about permission to represent a **Consultant**: client, rate, date. How firms handle permissions/RTR is their own process — Project S only stores the note.

**Consent proof**:
A team-scoped workspace record of Consent information — client, rate, validity window, RTR note. It is a record, not a verification and not proof across firms.
_Avoid_: authorization badge (Project S does not grant or verify permission)

**RTR** (right to represent):
The confirmation that a firm may submit a **Consultant** for a client; recorded on a **Consent proof**.

**Supply authorization**:
A partner's permission to market a **Consultant**. Never implied by merely storing the profile.

**Provenance**:
The append-only workspace history of actions on a record (who did what, when), hash-linked internally and exportable as a bundle file. It is a workspace record, not external proof over submissions, RTR or placements.
_Avoid_: audit, activity

**Activity**:
The human-readable feed of what a Team did.
_Avoid_: audit, provenance (Provenance is the workspace action history, not a feed)

**Fingerprint**:
A salted hash of an identity key or client name, used only for opt-in duplicate-warning lookups. Profiles are never shared across firms by Project S.
