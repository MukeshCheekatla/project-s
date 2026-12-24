CREATE TABLE "clientExportTemplate" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"clientId" text NOT NULL,
	"columns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fingerprintShare" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"publishedById" text NOT NULL,
	"fingerprint" text NOT NULL,
	"clientFingerprint" text NOT NULL,
	"windowStart" timestamp NOT NULL,
	"windowEnd" timestamp NOT NULL,
	"teamPseudonym" text NOT NULL,
	"publishedAt" timestamp DEFAULT now() NOT NULL,
	"revokedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "identityClaim" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"candidateId" text NOT NULL,
	"assertedById" text NOT NULL,
	"claimType" text NOT NULL,
	"value" text NOT NULL,
	"channel" text NOT NULL,
	"assertedAt" timestamp DEFAULT now() NOT NULL,
	"evidenceRef" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "legalHold" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"subjectType" text NOT NULL,
	"subjectId" text NOT NULL,
	"reason" text NOT NULL,
	"placedById" text NOT NULL,
	"placedAt" timestamp DEFAULT now() NOT NULL,
	"releasedById" text,
	"releasedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "registryHit" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"queriedById" text NOT NULL,
	"fingerprint" text NOT NULL,
	"clientFingerprint" text NOT NULL,
	"matchedWindowStart" timestamp,
	"matchedWindowEnd" timestamp,
	"queriedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "retentionPolicy" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"eventType" text NOT NULL,
	"retainDays" integer NOT NULL,
	"action" text DEFAULT 'archive' NOT NULL,
	"createdById" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "consentEvent" ADD COLUMN "revokedAt" timestamp;--> statement-breakpoint
ALTER TABLE "rateRecord" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "rateRecord" ADD COLUMN "sourceMessageId" text;--> statement-breakpoint
ALTER TABLE "rateRecord" ADD COLUMN "supersedesId" text;--> statement-breakpoint
ALTER TABLE "clientExportTemplate" ADD CONSTRAINT "clientExportTemplate_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clientExportTemplate" ADD CONSTRAINT "clientExportTemplate_clientId_client_id_fk" FOREIGN KEY ("clientId") REFERENCES "public"."client"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fingerprintShare" ADD CONSTRAINT "fingerprintShare_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fingerprintShare" ADD CONSTRAINT "fingerprintShare_publishedById_user_id_fk" FOREIGN KEY ("publishedById") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identityClaim" ADD CONSTRAINT "identityClaim_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identityClaim" ADD CONSTRAINT "identityClaim_candidateId_candidate_id_fk" FOREIGN KEY ("candidateId") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identityClaim" ADD CONSTRAINT "identityClaim_assertedById_user_id_fk" FOREIGN KEY ("assertedById") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legalHold" ADD CONSTRAINT "legalHold_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legalHold" ADD CONSTRAINT "legalHold_placedById_user_id_fk" FOREIGN KEY ("placedById") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legalHold" ADD CONSTRAINT "legalHold_releasedById_user_id_fk" FOREIGN KEY ("releasedById") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registryHit" ADD CONSTRAINT "registryHit_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registryHit" ADD CONSTRAINT "registryHit_queriedById_user_id_fk" FOREIGN KEY ("queriedById") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retentionPolicy" ADD CONSTRAINT "retentionPolicy_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retentionPolicy" ADD CONSTRAINT "retentionPolicy_createdById_user_id_fk" FOREIGN KEY ("createdById") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "client_export_template_team_client_unique" ON "clientExportTemplate" USING btree ("teamId","clientId");--> statement-breakpoint
CREATE UNIQUE INDEX "fingerprint_share_unique" ON "fingerprintShare" USING btree ("teamId","fingerprint","clientFingerprint","windowStart");--> statement-breakpoint
CREATE INDEX "fingerprint_share_lookup_idx" ON "fingerprintShare" USING btree ("fingerprint","clientFingerprint");--> statement-breakpoint
CREATE INDEX "fingerprint_share_team_idx" ON "fingerprintShare" USING btree ("teamId","publishedAt");--> statement-breakpoint
CREATE INDEX "identity_claim_team_candidate_idx" ON "identityClaim" USING btree ("teamId","candidateId");--> statement-breakpoint
CREATE INDEX "identity_claim_team_type_idx" ON "identityClaim" USING btree ("teamId","claimType");--> statement-breakpoint
CREATE INDEX "legal_hold_team_subject_idx" ON "legalHold" USING btree ("teamId","subjectType","subjectId");--> statement-breakpoint
CREATE INDEX "registry_hit_team_queried_idx" ON "registryHit" USING btree ("teamId","queriedAt");--> statement-breakpoint
CREATE UNIQUE INDEX "retention_policy_team_event_unique" ON "retentionPolicy" USING btree ("teamId","eventType");