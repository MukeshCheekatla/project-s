CREATE TYPE "public"."product_role" AS ENUM('bsr', 'tr');--> statement-breakpoint
UPDATE "teamMember" SET "role" = 'admin' WHERE "role" = 'owner';--> statement-breakpoint
ALTER TABLE "teamMember" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "teamMember" ALTER COLUMN "role" SET DEFAULT 'admin'::text;--> statement-breakpoint
DROP TYPE "public"."team_role";--> statement-breakpoint
CREATE TYPE "public"."team_role" AS ENUM('admin', 'recruiter');--> statement-breakpoint
ALTER TABLE "teamMember" ALTER COLUMN "role" SET DEFAULT 'admin'::"public"."team_role";--> statement-breakpoint
ALTER TABLE "teamMember" ALTER COLUMN "role" SET DATA TYPE "public"."team_role" USING "role"::"public"."team_role";--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "productRole" "product_role";