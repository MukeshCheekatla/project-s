CREATE TABLE "alertSubscription" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"name" text NOT NULL,
	"query" text DEFAULT '' NOT NULL,
	"filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "metricEvent" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text,
	"userId" text,
	"sessionId" text,
	"kind" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"userId" text NOT NULL,
	"alertId" text,
	"requirementId" text,
	"kind" text DEFAULT 'job_alert' NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"readAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alertSubscription" ADD CONSTRAINT "alertSubscription_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alertSubscription" ADD CONSTRAINT "alertSubscription_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metricEvent" ADD CONSTRAINT "metricEvent_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metricEvent" ADD CONSTRAINT "metricEvent_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_alertId_alertSubscription_id_fk" FOREIGN KEY ("alertId") REFERENCES "public"."alertSubscription"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_requirementId_requirement_id_fk" FOREIGN KEY ("requirementId") REFERENCES "public"."requirement"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alert_team_owner_active_idx" ON "alertSubscription" USING btree ("teamId","ownerId","active");--> statement-breakpoint
CREATE UNIQUE INDEX "alert_team_owner_name_unique" ON "alertSubscription" USING btree ("teamId","ownerId","name");--> statement-breakpoint
CREATE INDEX "metric_kind_created_idx" ON "metricEvent" USING btree ("kind","createdAt");--> statement-breakpoint
CREATE INDEX "metric_team_kind_created_idx" ON "metricEvent" USING btree ("teamId","kind","createdAt");--> statement-breakpoint
CREATE INDEX "notification_team_user_created_idx" ON "notification" USING btree ("teamId","userId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_alert_requirement_unique" ON "notification" USING btree ("alertId","requirementId") WHERE "alertId" is not null and "requirementId" is not null;