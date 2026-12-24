---
name: provenance-audit
description: Verify the append-only provenance chain, check legal holds and retention, and export a portable hashed bundle. Use when the user asks to audit records, prove what happened, or prepare an export.
---

# Provenance audit

## Order

1. Call `verify_integrity`, then `verify_chain_all`. Report chain validity and event volume before
   any interpretation.
2. Call `list_legal_holds` and `retention_report`. A legal hold always beats retention. Retention
   reports are advisory here; this product never deletes provenance.
3. Call `export_team_bundle` (or `export_provenance` for one identity) and give the checksum plus
   the offline verification step.
4. If the user asks for client-facing columns, call `export_client_submissions` with the saved
   template rather than inventing fields.

## Expected output

Chain validity and event volume first, then legal-hold/retention status,
then the bundle checksum and the offline verification step. If an
integrity check fails, report it plainly and stop — never edit records to
make the audit pass.

## Never

- Edit, redact in place or delete an event to make an audit clean.
- Present a registry match as proof of a global duplicate claim.
- Treat a checksum as a signature; it proves integrity, not who produced the record.
