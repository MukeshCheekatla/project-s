CREATE TABLE "consentProof" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"candidateId" text,
	"consentEventId" text,
	"identityKey" text NOT NULL,
	"clientName" text NOT NULL,
	"requirementKey" text,
	"rateUsd" integer,
	"scope" "consent_scope" DEFAULT 'submission' NOT NULL,
	"validFrom" timestamp NOT NULL,
	"validUntil" timestamp,
	"revokedAt" timestamp,
	"rtrAt" timestamp,
	"rtrNote" text,
	"sourceLabel" text,
	"proofKey" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provenanceBundle" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"sourceLabel" text NOT NULL,
	"payload" jsonb NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "consentProof" ADD CONSTRAINT "consentProof_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentProof" ADD CONSTRAINT "consentProof_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentProof" ADD CONSTRAINT "consentProof_candidateId_candidate_id_fk" FOREIGN KEY ("candidateId") REFERENCES "public"."candidate"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consentProof" ADD CONSTRAINT "consentProof_consentEventId_consentEvent_id_fk" FOREIGN KEY ("consentEventId") REFERENCES "public"."consentEvent"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provenanceBundle" ADD CONSTRAINT "provenanceBundle_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provenanceBundle" ADD CONSTRAINT "provenanceBundle_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "consent_proof_team_key_unique" ON "consentProof" USING btree ("teamId","proofKey");--> statement-breakpoint
CREATE INDEX "consent_proof_team_identity_idx" ON "consentProof" USING btree ("teamId","identityKey");--> statement-breakpoint
CREATE INDEX "consent_proof_team_client_idx" ON "consentProof" USING btree ("teamId","clientName");--> statement-breakpoint
CREATE UNIQUE INDEX "provenance_bundle_team_key_unique" ON "provenanceBundle" USING btree ("teamId","key");