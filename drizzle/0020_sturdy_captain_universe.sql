ALTER TABLE "candidate" ADD COLUMN "workAuthorizationConfirmedAt" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "rateConfirmedAt" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "availabilityConfirmedAt" timestamp DEFAULT now() NOT NULL;