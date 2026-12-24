CREATE TABLE "teamDomain" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"domain" text NOT NULL,
	"createdById" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "teamDomain_domain_unique" UNIQUE("domain")
);
--> statement-breakpoint
ALTER TABLE "teamDomain" ADD CONSTRAINT "teamDomain_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teamDomain" ADD CONSTRAINT "teamDomain_createdById_user_id_fk" FOREIGN KEY ("createdById") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "team_domain_team_idx" ON "teamDomain" USING btree ("teamId");