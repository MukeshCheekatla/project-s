ALTER TABLE "candidate" ADD COLUMN "claimedById" text;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "claimTokenHash" text;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "claimTokenExpiresAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "candidate" ADD CONSTRAINT "candidate_claimedById_user_id_fk" FOREIGN KEY ("claimedById") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "candidate_claim_token_idx" ON "candidate" USING btree ("claimTokenHash");--> statement-breakpoint
CREATE INDEX "candidate_claimed_by_idx" ON "candidate" USING btree ("claimedById");