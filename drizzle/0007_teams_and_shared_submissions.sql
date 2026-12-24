CREATE TYPE "public"."interview_round" AS ENUM('screening', 'l1', 'l2', 'l3', 'f2f', 'hr', 'other');--> statement-breakpoint
CREATE TYPE "public"."interview_status" AS ENUM('scheduled', 'completed', 'cleared', 'rejected', 'cancelled', 'no_show', 'pending_feedback');--> statement-breakpoint
CREATE TYPE "public"."team_role" AS ENUM('owner', 'admin', 'recruiter');--> statement-breakpoint
CREATE TYPE "public"."vendor_chain" AS ENUM('direct_client', 'client_imp_v', 'client_pv_v', 'other');--> statement-breakpoint
CREATE TYPE "public"."work_mode" AS ENUM('onsite', 'remote', 'hybrid');--> statement-breakpoint
ALTER TYPE "public"."availability" ADD VALUE 'on_hold' BEFORE 'unavailable';--> statement-breakpoint
CREATE TABLE "interview" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"submissionId" text,
	"candidateId" text,
	"candidateName" text NOT NULL,
	"salesPersonId" text,
	"salesPersonName" text,
	"managerName" text,
	"scheduledAt" timestamp NOT NULL,
	"round" "interview_round" DEFAULT 'l1' NOT NULL,
	"status" "interview_status" DEFAULT 'scheduled' NOT NULL,
	"durationMinutes" integer,
	"technology" text,
	"vendorCompany" text,
	"implementationPartner" text,
	"clientName" text,
	"rateUsd" integer,
	"rateNote" text,
	"arrangedBy" text,
	"callWith" text,
	"feedback" text,
	"customFields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "team" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"inviteCode" text NOT NULL,
	"createdById" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "team_inviteCode_unique" UNIQUE("inviteCode")
);
--> statement-breakpoint
CREATE TABLE "teamMember" (
	"teamId" text NOT NULL,
	"userId" text NOT NULL,
	"role" "team_role" DEFAULT 'recruiter' NOT NULL,
	"isDefault" boolean DEFAULT false NOT NULL,
	"joinedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "teamMember_teamId_userId_pk" PRIMARY KEY("teamId","userId")
);
--> statement-breakpoint
ALTER TABLE "submission" DROP CONSTRAINT "submission_candidateId_candidate_id_fk";
--> statement-breakpoint
ALTER TABLE "submission" DROP CONSTRAINT "submission_requirementId_requirement_id_fk";
--> statement-breakpoint
ALTER TABLE "submission" DROP CONSTRAINT "submission_consentEventId_consentEvent_id_fk";
--> statement-breakpoint
DROP INDEX "activity_event_owner_created_idx";--> statement-breakpoint
DROP INDEX "bench_owner_name_unique";--> statement-breakpoint
DROP INDEX "bench_owner_idx";--> statement-breakpoint
DROP INDEX "candidate_owner_idx";--> statement-breakpoint
DROP INDEX "candidate_owner_availability_idx";--> statement-breakpoint
DROP INDEX "client_owner_name_unique";--> statement-breakpoint
DROP INDEX "consent_event_owner_candidate_idx";--> statement-breakpoint
DROP INDEX "submission_owner_candidate_requirement_unique";--> statement-breakpoint
DROP INDEX "submission_owner_status_idx";--> statement-breakpoint
ALTER TABLE "submission" ALTER COLUMN "candidateId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "submission" ALTER COLUMN "requirementId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "submission" ALTER COLUMN "consentEventId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "submission" ALTER COLUMN "rateUsd" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "activityEvent" ADD COLUMN "teamId" text;--> statement-breakpoint
ALTER TABLE "activityEvent" ADD COLUMN "actorId" text;--> statement-breakpoint
ALTER TABLE "bench" ADD COLUMN "teamId" text;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "teamId" text;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "assignedToId" text;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "companyName" text;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "workMode" "work_mode";--> statement-breakpoint
ALTER TABLE "client" ADD COLUMN "teamId" text;--> statement-breakpoint
ALTER TABLE "consentEvent" ADD COLUMN "teamId" text;--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "teamId" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "teamId" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "recruiterId" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "recruiterName" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "candidateName" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "chain" "vendor_chain" DEFAULT 'client_imp_v' NOT NULL;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "technology" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "vendorCompany" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "implementationPartner" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "clientName" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "rateNote" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "location" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "feedback" text;--> statement-breakpoint
ALTER TABLE "submission" ADD COLUMN "customFields" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
-- Backfill: every user who already owns rows gets a personal team and an owner membership.
INSERT INTO "team" ("id", "name", "inviteCode", "createdById")
SELECT
	'team_' || u."id",
	left(coalesce(nullif(trim(u."name"), ''), 'My') || ' team', 60),
	upper(substring(md5(u."id" || random()::text), 1, 8)),
	u."id"
FROM "user" u
WHERE u."id" IN (
	SELECT "ownerId" FROM "bench"
	UNION SELECT "ownerId" FROM "candidate"
	UNION SELECT "ownerId" FROM "client"
	UNION SELECT "ownerId" FROM "requirement"
	UNION SELECT "ownerId" FROM "consentEvent"
	UNION SELECT "ownerId" FROM "submission"
	UNION SELECT "ownerId" FROM "activityEvent"
);--> statement-breakpoint
INSERT INTO "teamMember" ("teamId", "userId", "role", "isDefault")
SELECT t."id", t."createdById", 'owner', true
FROM "team" t
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "bench" SET "teamId" = 'team_' || "ownerId";--> statement-breakpoint
UPDATE "candidate" SET "teamId" = 'team_' || "ownerId";--> statement-breakpoint
UPDATE "client" SET "teamId" = 'team_' || "ownerId";--> statement-breakpoint
UPDATE "requirement" SET "teamId" = 'team_' || "ownerId";--> statement-breakpoint
UPDATE "consentEvent" SET "teamId" = 'team_' || "ownerId";--> statement-breakpoint
UPDATE "submission" SET "teamId" = 'team_' || "ownerId";--> statement-breakpoint
UPDATE "activityEvent" SET "teamId" = 'team_' || "ownerId";--> statement-breakpoint
UPDATE "candidate" SET "assignedToId" = "ownerId";--> statement-breakpoint
UPDATE "activityEvent" SET "actorId" = "ownerId";--> statement-breakpoint
UPDATE "submission" s
SET "recruiterId" = s."ownerId", "recruiterName" = u."name"
FROM "user" u
WHERE u."id" = s."ownerId";--> statement-breakpoint
UPDATE "submission" s
SET "candidateName" = c."fullName"
FROM "candidate" c
WHERE c."id" = s."candidateId" AND s."candidateName" IS NULL;--> statement-breakpoint
UPDATE "submission" SET "candidateName" = 'Unknown consultant' WHERE "candidateName" IS NULL;--> statement-breakpoint
ALTER TABLE "activityEvent" ALTER COLUMN "teamId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "bench" ALTER COLUMN "teamId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "candidate" ALTER COLUMN "teamId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "client" ALTER COLUMN "teamId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "consentEvent" ALTER COLUMN "teamId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "requirement" ALTER COLUMN "teamId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "submission" ALTER COLUMN "teamId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "submission" ALTER COLUMN "candidateName" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "interview" ADD CONSTRAINT "interview_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview" ADD CONSTRAINT "interview_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview" ADD CONSTRAINT "interview_submissionId_submission_id_fk" FOREIGN KEY ("submissionId") REFERENCES "public"."submission"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview" ADD CONSTRAINT "interview_candidateId_candidate_id_fk" FOREIGN KEY ("candidateId") REFERENCES "public"."candidate"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview" ADD CONSTRAINT "interview_salesPersonId_user_id_fk" FOREIGN KEY ("salesPersonId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_createdById_user_id_fk" FOREIGN KEY ("createdById") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teamMember" ADD CONSTRAINT "teamMember_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teamMember" ADD CONSTRAINT "teamMember_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "interview_team_date_idx" ON "interview" USING btree ("teamId","scheduledAt");--> statement-breakpoint
CREATE INDEX "interview_team_status_idx" ON "interview" USING btree ("teamId","status");--> statement-breakpoint
CREATE INDEX "interview_team_candidate_idx" ON "interview" USING btree ("teamId","candidateId");--> statement-breakpoint
CREATE INDEX "interview_submission_idx" ON "interview" USING btree ("submissionId");--> statement-breakpoint
CREATE INDEX "team_created_by_idx" ON "team" USING btree ("createdById");--> statement-breakpoint
CREATE INDEX "team_member_user_idx" ON "teamMember" USING btree ("userId");--> statement-breakpoint
CREATE UNIQUE INDEX "team_member_default_unique" ON "teamMember" USING btree ("userId") WHERE "teamMember"."isDefault" = true;--> statement-breakpoint
ALTER TABLE "activityEvent" ADD CONSTRAINT "activityEvent_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activityEvent" ADD CONSTRAINT "activityEvent_actorId_user_id_fk" FOREIGN KEY ("actorId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bench" ADD CONSTRAINT "bench_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate" ADD CONSTRAINT "candidate_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate" ADD CONSTRAINT "candidate_assignedToId_user_id_fk" FOREIGN KEY ("assignedToId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client" ADD CONSTRAINT "client_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentEvent" ADD CONSTRAINT "consentEvent_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement" ADD CONSTRAINT "requirement_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission" ADD CONSTRAINT "submission_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission" ADD CONSTRAINT "submission_recruiterId_user_id_fk" FOREIGN KEY ("recruiterId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission" ADD CONSTRAINT "submission_candidateId_candidate_id_fk" FOREIGN KEY ("candidateId") REFERENCES "public"."candidate"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission" ADD CONSTRAINT "submission_requirementId_requirement_id_fk" FOREIGN KEY ("requirementId") REFERENCES "public"."requirement"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission" ADD CONSTRAINT "submission_consentEventId_consentEvent_id_fk" FOREIGN KEY ("consentEventId") REFERENCES "public"."consentEvent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_event_team_created_idx" ON "activityEvent" USING btree ("teamId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "bench_team_name_unique" ON "bench" USING btree ("teamId","name");--> statement-breakpoint
CREATE INDEX "bench_team_idx" ON "bench" USING btree ("teamId");--> statement-breakpoint
CREATE INDEX "candidate_team_idx" ON "candidate" USING btree ("teamId");--> statement-breakpoint
CREATE INDEX "candidate_team_availability_idx" ON "candidate" USING btree ("teamId","availability");--> statement-breakpoint
CREATE INDEX "candidate_assignee_idx" ON "candidate" USING btree ("assignedToId");--> statement-breakpoint
CREATE INDEX "candidate_team_name_idx" ON "candidate" USING btree ("teamId","fullName");--> statement-breakpoint
CREATE UNIQUE INDEX "client_team_name_unique" ON "client" USING btree ("teamId","name");--> statement-breakpoint
CREATE INDEX "client_team_idx" ON "client" USING btree ("teamId");--> statement-breakpoint
CREATE INDEX "consent_event_team_candidate_idx" ON "consentEvent" USING btree ("teamId","candidateId");--> statement-breakpoint
CREATE INDEX "requirement_team_status_idx" ON "requirement" USING btree ("teamId","status");--> statement-breakpoint
CREATE INDEX "submission_team_status_idx" ON "submission" USING btree ("teamId","status");--> statement-breakpoint
CREATE INDEX "submission_team_date_idx" ON "submission" USING btree ("teamId","submittedAt");--> statement-breakpoint
CREATE INDEX "submission_team_candidate_idx" ON "submission" USING btree ("teamId","candidateId");--> statement-breakpoint
CREATE INDEX "submission_team_recruiter_idx" ON "submission" USING btree ("teamId","recruiterId");
