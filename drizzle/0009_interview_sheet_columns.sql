ALTER TABLE "interview" ADD COLUMN "companyName" text;--> statement-breakpoint
ALTER TABLE "interview" ADD COLUMN "importKey" text;--> statement-breakpoint
CREATE UNIQUE INDEX "interview_team_import_key_idx" ON "interview" USING btree ("teamId","importKey") WHERE "interview"."importKey" is not null;