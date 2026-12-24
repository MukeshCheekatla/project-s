CREATE TABLE "individualProfile" (
	"userId" text PRIMARY KEY NOT NULL,
	"firstName" text DEFAULT '' NOT NULL,
	"lastName" text DEFAULT '' NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"skills" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"location" text,
	"workAuthorization" text,
	"experienceYears" integer,
	"rateUsd" integer,
	"availability" "availability" DEFAULT 'available' NOT NULL,
	"workMode" "work_mode",
	"phone" text,
	"linkedinUrl" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobApplication" (
	"id" text PRIMARY KEY NOT NULL,
	"requirementId" text NOT NULL,
	"userId" text NOT NULL,
	"note" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "individualProfile" ADD CONSTRAINT "individualProfile_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobApplication" ADD CONSTRAINT "jobApplication_requirementId_requirement_id_fk" FOREIGN KEY ("requirementId") REFERENCES "public"."requirement"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobApplication" ADD CONSTRAINT "jobApplication_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "job_application_requirement_user_unique" ON "jobApplication" USING btree ("requirementId","userId");--> statement-breakpoint
CREATE INDEX "job_application_user_idx" ON "jobApplication" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "job_application_requirement_idx" ON "jobApplication" USING btree ("requirementId");