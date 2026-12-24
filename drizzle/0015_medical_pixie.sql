CREATE TABLE "consultantVersion" (
	"id" text PRIMARY KEY NOT NULL,
	"candidateId" text NOT NULL,
	"version" integer NOT NULL,
	"source" text NOT NULL,
	"payload" jsonb NOT NULL,
	"resumeSha256" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"ownerId" text NOT NULL,
	"teamId" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "consultantVersion" ADD CONSTRAINT "consultantVersion_candidateId_candidate_id_fk" FOREIGN KEY ("candidateId") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultantVersion" ADD CONSTRAINT "consultantVersion_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultantVersion" ADD CONSTRAINT "consultantVersion_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "consultant_version_unique" ON "consultantVersion" USING btree ("candidateId","version");--> statement-breakpoint
CREATE INDEX "consultant_version_team_idx" ON "consultantVersion" USING btree ("teamId");