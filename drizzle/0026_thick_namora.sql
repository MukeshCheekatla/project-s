-- Team roles: owner / admin / member.
-- Existing data is mapped before the type is swapped: recruiter -> member,
-- admin stays admin, then the earliest-joined admin of every company becomes
-- its owner so each company has exactly one owner.
ALTER TABLE "invitation" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "teamMember" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "invitation" ALTER COLUMN "role" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "teamMember" ALTER COLUMN "role" DROP DEFAULT;--> statement-breakpoint
UPDATE "teamMember" SET "role" = 'member' WHERE "role" = 'recruiter';--> statement-breakpoint
UPDATE "invitation" SET "role" = 'member' WHERE "role" = 'recruiter';--> statement-breakpoint
DROP TYPE "public"."team_role";--> statement-breakpoint
CREATE TYPE "public"."team_role" AS ENUM('owner', 'admin', 'member');--> statement-breakpoint
ALTER TABLE "invitation" ALTER COLUMN "role" SET DATA TYPE "public"."team_role" USING "role"::"public"."team_role";--> statement-breakpoint
ALTER TABLE "teamMember" ALTER COLUMN "role" SET DATA TYPE "public"."team_role" USING "role"::"public"."team_role";--> statement-breakpoint
ALTER TABLE "invitation" ALTER COLUMN "role" SET DEFAULT 'member'::"public"."team_role";--> statement-breakpoint
ALTER TABLE "teamMember" ALTER COLUMN "role" SET DEFAULT 'member'::"public"."team_role";--> statement-breakpoint
UPDATE "teamMember" AS tm
SET "role" = 'owner'
WHERE tm."role" = 'admin'
  AND NOT EXISTS (
    SELECT 1 FROM "teamMember" AS earlier
    WHERE earlier."teamId" = tm."teamId"
      AND earlier."role" = 'admin'
      AND (
        earlier."joinedAt" < tm."joinedAt"
        OR (earlier."joinedAt" = tm."joinedAt" AND earlier."userId" < tm."userId")
      )
  );--> statement-breakpoint
-- Defensive: a company with no admin at all still needs an owner.
UPDATE "teamMember" AS tm
SET "role" = 'owner'
WHERE NOT EXISTS (
    SELECT 1 FROM "teamMember" AS owner
    WHERE owner."teamId" = tm."teamId" AND owner."role" = 'owner'
  )
  AND NOT EXISTS (
    SELECT 1 FROM "teamMember" AS earlier
    WHERE earlier."teamId" = tm."teamId"
      AND (
        earlier."joinedAt" < tm."joinedAt"
        OR (earlier."joinedAt" = tm."joinedAt" AND earlier."userId" < tm."userId")
      )
  );--> statement-breakpoint
-- Invitations grant ordinary membership only; a legacy admin invite must not escalate.
UPDATE "invitation" SET "role" = 'member' WHERE "role" <> 'member';
