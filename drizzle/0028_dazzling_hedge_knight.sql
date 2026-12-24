ALTER TABLE "candidate" ADD COLUMN "linkedinUrl" text;--> statement-breakpoint
CREATE INDEX "candidate_team_linkedin_idx" ON "candidate" USING btree ("teamId","linkedinUrl");