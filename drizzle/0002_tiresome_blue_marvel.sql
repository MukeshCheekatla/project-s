ALTER TABLE "candidate" ADD COLUMN "experienceYears" integer;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "customFields" jsonb DEFAULT '{}'::jsonb NOT NULL;