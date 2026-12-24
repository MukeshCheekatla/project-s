CREATE TYPE "public"."employment_type" AS ENUM('c2c', 'w2', 'c2h', 'fulltime');--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "employmentType" "employment_type" DEFAULT 'c2c' NOT NULL;--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "workMode" "work_mode";--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "experienceMin" integer;--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "experienceMax" integer;--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "recruiterEmail" text;--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "isPublic" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "publishedAt" timestamp;--> statement-breakpoint
ALTER TABLE "requirement" ADD COLUMN "slug" text;--> statement-breakpoint
CREATE INDEX "requirement_team_public_idx" ON "requirement" USING btree ("teamId","isPublic","status","createdAt");--> statement-breakpoint
CREATE INDEX "requirement_team_work_mode_idx" ON "requirement" USING btree ("teamId","workMode");--> statement-breakpoint
CREATE INDEX "requirement_team_employment_type_idx" ON "requirement" USING btree ("teamId","employmentType");--> statement-breakpoint
CREATE UNIQUE INDEX "requirement_team_slug_unique" ON "requirement" USING btree ("teamId","slug") WHERE "requirement"."slug" is not null;