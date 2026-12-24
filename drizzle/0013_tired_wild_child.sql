ALTER TABLE "candidate" ADD COLUMN "identityKey" text;--> statement-breakpoint
CREATE INDEX "candidate_team_identity_idx" ON "candidate" USING btree ("teamId","identityKey");