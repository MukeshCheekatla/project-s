CREATE TYPE "public"."join_request_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."platform_admin_action" AS ENUM('company_verified', 'company_pending', 'company_suspended', 'job_hidden', 'consultant_hidden');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('open', 'investigating', 'action_taken', 'dismissed', 'closed');--> statement-breakpoint
CREATE TYPE "public"."team_status" AS ENUM('pending', 'verified', 'suspended');--> statement-breakpoint
CREATE TABLE "platformAuditLog" (
	"id" text PRIMARY KEY NOT NULL,
	"actorId" text,
	"actorEmail" text NOT NULL,
	"action" "platform_admin_action" NOT NULL,
	"targetType" text NOT NULL,
	"targetId" text NOT NULL,
	"targetLabel" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teamJoinRequest" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"userId" text NOT NULL,
	"status" "join_request_status" DEFAULT 'pending' NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"decidedById" text,
	"decidedAt" timestamp
);
--> statement-breakpoint
ALTER TABLE "team" ADD COLUMN "status" "team_status" DEFAULT 'verified' NOT NULL;--> statement-breakpoint
ALTER TABLE "platformAuditLog" ADD CONSTRAINT "platformAuditLog_actorId_user_id_fk" FOREIGN KEY ("actorId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teamJoinRequest" ADD CONSTRAINT "teamJoinRequest_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teamJoinRequest" ADD CONSTRAINT "teamJoinRequest_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teamJoinRequest" ADD CONSTRAINT "teamJoinRequest_decidedById_user_id_fk" FOREIGN KEY ("decidedById") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "platform_audit_log_created_idx" ON "platformAuditLog" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX "team_join_request_team_idx" ON "teamJoinRequest" USING btree ("teamId");--> statement-breakpoint
CREATE UNIQUE INDEX "team_join_request_pending_unique" ON "teamJoinRequest" USING btree ("teamId","userId") WHERE "teamJoinRequest"."status" = 'pending';