---
name: bench-shortlist
description: Build a defensible shortlist from the consultant bench with duplicate screening and score factors. Use when the user asks who is available, to shortlist candidates, or to compare consultants for a role.
---

# Bench shortlist

## Order

1. Parse the role into must-have skills, location/work authorization, availability and rate ceiling.
2. Call `search_consultants` with the keywords and availability. Stay inside the caller's company.
3. For each serious candidate call `check_duplicate` with `benchId` and `fullName`. Report a
   duplicate warning as in-firm only.
4. Call `request_resume` for the requirement to get the score payload. Show the factors and the
   gaps, not a bare score.
5. Present a ranked shortlist with evidence per candidate. Ask before calling `shortlist`, because
   it changes submission state.

## Expected output

A ranked shortlist with the score factors and gaps per candidate — never a
bare score. If the role is missing its must-haves (skills, location, rate
ceiling), ask for them before searching; do not guess a ceiling.

## Never

- Invent a candidate's visa, rate or availability; use `record_identity_claim` only for a fact the
  user actually asserted, with its channel.
- Include consultants from another company.
