CREATE TYPE "public"."billing_status" AS ENUM('incomplete', 'trialing', 'active', 'past_due', 'canceled', 'paused', 'revoked');--> statement-breakpoint
CREATE TABLE "billingWebhookEvent" (
	"id" text PRIMARY KEY NOT NULL,
	"webhookId" text NOT NULL,
	"eventType" text NOT NULL,
	"teamId" text,
	"polarSubscriptionId" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"processedAt" timestamp DEFAULT now() NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teamBilling" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"polarCustomerId" text,
	"polarSubscriptionId" text,
	"polarProductId" text,
	"status" "billing_status" DEFAULT 'incomplete' NOT NULL,
	"seats" integer DEFAULT 0 NOT NULL,
	"currentPeriodEnd" timestamp,
	"cancelAtPeriodEnd" boolean DEFAULT false NOT NULL,
	"trialEndsAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "billingWebhookEvent" ADD CONSTRAINT "billingWebhookEvent_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teamBilling" ADD CONSTRAINT "teamBilling_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_webhook_id_unique" ON "billingWebhookEvent" USING btree ("webhookId");--> statement-breakpoint
CREATE INDEX "billing_webhook_team_idx" ON "billingWebhookEvent" USING btree ("teamId","processedAt");--> statement-breakpoint
CREATE UNIQUE INDEX "team_billing_team_unique" ON "teamBilling" USING btree ("teamId");--> statement-breakpoint
CREATE UNIQUE INDEX "team_billing_subscription_unique" ON "teamBilling" USING btree ("polarSubscriptionId");