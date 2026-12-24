ALTER TABLE "candidate" ADD COLUMN "relocateTo" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "anywhereUs" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "remoteOnly" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "interviewRemoteOk" boolean;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "interviewOnsiteOk" boolean;