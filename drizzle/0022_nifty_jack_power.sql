CREATE TYPE "public"."invitation_status" AS ENUM('pending', 'accepted', 'revoked', 'expired');--> statement-breakpoint
CREATE TABLE "invitation" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"email" text NOT NULL,
	"productRole" "product_role" NOT NULL,
	"role" "team_role" DEFAULT 'recruiter' NOT NULL,
	"tokenHash" text NOT NULL,
	"invitedById" text NOT NULL,
	"status" "invitation_status" DEFAULT 'pending' NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"acceptedAt" timestamp,
	"acceptedById" text,
	"revokedAt" timestamp,
	"lastSentAt" timestamp DEFAULT now() NOT NULL,
	"resendCount" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "team" DROP CONSTRAINT "team_inviteCode_unique";--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "linkedin" text;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_invitedById_user_id_fk" FOREIGN KEY ("invitedById") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_acceptedById_user_id_fk" FOREIGN KEY ("acceptedById") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invitation_token_hash_unique" ON "invitation" USING btree ("tokenHash");--> statement-breakpoint
CREATE UNIQUE INDEX "invitation_team_email_pending_unique" ON "invitation" USING btree ("teamId","email") WHERE "invitation"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "invitation_team_status_idx" ON "invitation" USING btree ("teamId","status");--> statement-breakpoint
ALTER TABLE "team" DROP COLUMN "inviteCode";