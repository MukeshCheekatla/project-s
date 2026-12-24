ALTER TABLE "candidate" ADD COLUMN "publicVisibleAt" timestamp with time zone;--> statement-breakpoint
UPDATE "candidate" SET "publicVisibleAt" = "createdAt" WHERE "availability" = 'available';