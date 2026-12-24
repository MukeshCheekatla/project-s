CREATE TABLE "bench" (
	"id" text PRIMARY KEY NOT NULL,
	"ownerId" text NOT NULL,
	"name" text NOT NULL,
	"fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "candidate" ADD COLUMN "benchId" text;--> statement-breakpoint
INSERT INTO "bench" ("id", "ownerId", "name", "fields", "position")
SELECT gen_random_uuid()::text, "ownerId", 'Bench', COALESCE("candidateFields", '[]'::jsonb), 0
FROM "workspace";--> statement-breakpoint
INSERT INTO "bench" ("id", "ownerId", "name", "fields", "position")
SELECT gen_random_uuid()::text, owners."ownerId", 'Bench', '[]'::jsonb, 0
FROM (SELECT DISTINCT "ownerId" FROM "candidate") AS owners
WHERE NOT EXISTS (SELECT 1 FROM "bench" b WHERE b."ownerId" = owners."ownerId");--> statement-breakpoint
UPDATE "candidate"
SET "benchId" = b."id"
FROM "bench" b
WHERE "candidate"."ownerId" = b."ownerId";--> statement-breakpoint
ALTER TABLE "candidate" ALTER COLUMN "benchId" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "bench" ADD CONSTRAINT "bench_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bench_owner_name_unique" ON "bench" USING btree ("ownerId","name");--> statement-breakpoint
CREATE INDEX "bench_owner_idx" ON "bench" USING btree ("ownerId");--> statement-breakpoint
ALTER TABLE "candidate" ADD CONSTRAINT "candidate_benchId_bench_id_fk" FOREIGN KEY ("benchId") REFERENCES "public"."bench"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "candidate_bench_idx" ON "candidate" USING btree ("benchId");
