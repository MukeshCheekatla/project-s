CREATE TYPE "public"."client_kind" AS ENUM('client', 'vendor', 'both');--> statement-breakpoint
CREATE TYPE "public"."consent_scope" AS ENUM('representation', 'submission');--> statement-breakpoint
CREATE TYPE "public"."requirement_status" AS ENUM('open', 'closed', 'expired');--> statement-breakpoint
CREATE TYPE "public"."submission_status" AS ENUM('submitted', 'reviewing', 'interview', 'placed', 'rejected', 'withdrawn');--> statement-breakpoint
CREATE TABLE "activityEvent" (
	"id" text PRIMARY KEY NOT NULL,
	"ownerId" text NOT NULL,
	"candidateId" text,
	"submissionId" text,
	"requirementId" text,
	"kind" text NOT NULL,
	"summary" text NOT NULL,
	"metadata" jsonb,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client" (
	"id" text PRIMARY KEY NOT NULL,
	"ownerId" text NOT NULL,
	"name" text NOT NULL,
	"kind" "client_kind" NOT NULL,
	"location" text,
	"notes" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consentEvent" (
	"id" text PRIMARY KEY NOT NULL,
	"ownerId" text NOT NULL,
	"candidateId" text NOT NULL,
	"requirementId" text,
	"recipient" text NOT NULL,
	"rateUsd" integer,
	"validFrom" timestamp NOT NULL,
	"validUntil" timestamp,
	"scope" "consent_scope" DEFAULT 'representation' NOT NULL,
	"note" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "requirement" (
	"id" text PRIMARY KEY NOT NULL,
	"ownerId" text NOT NULL,
	"title" text NOT NULL,
	"clientId" text NOT NULL,
	"skills" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"location" text,
	"workAuthorization" text,
	"rateUsd" integer,
	"status" "requirement_status" DEFAULT 'open' NOT NULL,
	"expiresAt" timestamp,
	"notes" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "submission" (
	"id" text PRIMARY KEY NOT NULL,
	"ownerId" text NOT NULL,
	"candidateId" text NOT NULL,
	"requirementId" text NOT NULL,
	"consentEventId" text NOT NULL,
	"recipient" text NOT NULL,
	"rateUsd" integer NOT NULL,
	"status" "submission_status" DEFAULT 'submitted' NOT NULL,
	"note" text,
	"submittedAt" timestamp DEFAULT now() NOT NULL,
	"closedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activityEvent" ADD CONSTRAINT "activityEvent_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activityEvent" ADD CONSTRAINT "activityEvent_candidateId_candidate_id_fk" FOREIGN KEY ("candidateId") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activityEvent" ADD CONSTRAINT "activityEvent_submissionId_submission_id_fk" FOREIGN KEY ("submissionId") REFERENCES "public"."submission"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activityEvent" ADD CONSTRAINT "activityEvent_requirementId_requirement_id_fk" FOREIGN KEY ("requirementId") REFERENCES "public"."requirement"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client" ADD CONSTRAINT "client_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentEvent" ADD CONSTRAINT "consentEvent_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentEvent" ADD CONSTRAINT "consentEvent_candidateId_candidate_id_fk" FOREIGN KEY ("candidateId") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentEvent" ADD CONSTRAINT "consentEvent_requirementId_requirement_id_fk" FOREIGN KEY ("requirementId") REFERENCES "public"."requirement"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_clientId_client_id_fk" FOREIGN KEY ("clientId") REFERENCES "public"."client"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission" ADD CONSTRAINT "submission_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission" ADD CONSTRAINT "submission_candidateId_candidate_id_fk" FOREIGN KEY ("candidateId") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission" ADD CONSTRAINT "submission_requirementId_requirement_id_fk" FOREIGN KEY ("requirementId") REFERENCES "public"."requirement"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission" ADD CONSTRAINT "submission_consentEventId_consentEvent_id_fk" FOREIGN KEY ("consentEventId") REFERENCES "public"."consentEvent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_event_owner_created_idx" ON "activityEvent" USING btree ("ownerId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "client_owner_name_unique" ON "client" USING btree ("ownerId","name");--> statement-breakpoint
CREATE INDEX "consent_event_owner_candidate_idx" ON "consentEvent" USING btree ("ownerId","candidateId");--> statement-breakpoint
CREATE UNIQUE INDEX "submission_owner_candidate_requirement_unique" ON "submission" USING btree ("ownerId","candidateId","requirementId");--> statement-breakpoint
CREATE INDEX "submission_owner_status_idx" ON "submission" USING btree ("ownerId","status");