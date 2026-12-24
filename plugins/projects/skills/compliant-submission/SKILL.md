---
name: compliant-submission
description: Submit a consultant to a requirement only after representation authorization, rate confirmation and conflict checks. Use whenever the user asks to submit, put forward or send a consultant to a client.
---

# Compliant submission

A submission is a commercial act. Never skip a gate to make the request succeed.

## Order

1. **Confirm the people and the requirement.** Use `list_consultants` / `search_consultants` and
   `list_requirements`. If either side is ambiguous, ask before acting.
2. **Authorization.** Call `list_authorizations` for the consultant. It must cover the client and
   the submission date for scope `submission`. If it does not, collect the evidence and call
   `record_authorization`. Never infer consent from an old placement or a resume on file.
3. **Rate.** If the requirement has no rate or the consultant's rate is unconfirmed, call
   `confirm_rate` with the source. Do not estimate or average a rate.
4. **Conflicts.** Call `query_conflicts`. An in-firm warning is a hold; a registry result is an
   opt-in warning only. Say so plainly.
5. **Submit.** Call `create_submission` to record/track the submission (consent must already
   pass: authorization + rate + conflicts). The actual submission still goes by email between
   the firms — Project S never sends or replaces that email flow. If it refuses, quote the
   refusal reason and the evidence needed to unblock it. Do not try an alternate path.
6. **Record the outcome.** Use `log_response` for a real reply, and `update_submission_status` for
   a status change.

## Expected output

Either a confirmed submission with what was checked (authorization scope,
rate source, conflict result), or the service's exact refusal reason plus
the evidence that would unblock it. If the consultant, requirement or
client is ambiguous or missing, stop and ask — an incomplete request is a
question, not a submission attempt.

## Never

- Pass a company, owner or role identifier as an argument; identity always comes from the token.
- Claim global duplicate protection from a registry hit.
- Keep a withdrawn consent looking active: when a consultant withdraws, call
  `revoke_authorization` (BSR records) or `revoke_consent` (consultant
  proofs) and confirm the gate via `check_submission_eligibility`. Withdrawal
  keeps history; it closes future submissions.
- Delete or rewrite provenance.
