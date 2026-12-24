CREATE TABLE "requirementVersion" (
	"id" text PRIMARY KEY NOT NULL,
	"requirementId" text NOT NULL,
	"version" integer NOT NULL,
	"source" text NOT NULL,
	"payload" jsonb NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"ownerId" text NOT NULL,
	"teamId" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "requirementVersion" ADD CONSTRAINT "requirementVersion_requirementId_requirement_id_fk" FOREIGN KEY ("requirementId") REFERENCES "public"."requirement"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirementVersion" ADD CONSTRAINT "requirementVersion_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirementVersion" ADD CONSTRAINT "requirementVersion_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "requirement_version_unique" ON "requirementVersion" USING btree ("requirementId","version");--> statement-breakpoint
CREATE INDEX "requirement_version_team_idx" ON "requirementVersion" USING btree ("teamId");