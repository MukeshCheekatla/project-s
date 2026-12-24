---
name: get-started
description: Set up a Project S company workspace from chat — confirm the signed-in account and company, then create the first client, requirement and consultant. Use when the user is new to Project S, asks to get started or onboard, or has an empty workspace.
---

# Get started with Project S

Company membership is created only at company-email signup. Never create a
company or ask for an invite code; the token already carries the company.

## Order

1. Call `whoami` to show the account, company, company role, product role and
   MCP role. Call `get_profile` if available to confirm the connected profile.
2. Call `list_company_members`. If a teammate needs their own token, a company
   admin can call `issue_access_token`; tokens are shown once, so tell the
   user to store it safely.
3. Create the first client with `create_client`, then the first requirement
   with `create_requirement` (or `post_requirement` with the raw JD text).
4. Add one consultant with `upsert_consultant` (or `post_consultant` with the
   raw resume text), then call `whoami` and `dashboard_summary` to confirm
   the workspace is usable.

## Expected output

A short confirmation naming the company and role from `whoami`, what was
created (client, requirement, consultant), and the next useful action. If
input is incomplete, ask for the real names, rates and consent evidence —
do not fill gaps with plausible data.

## Never

- Invent a company, member, rate or consent fact.
- Pass a company, owner or role identifier as an argument; identity always
  comes from the token.
