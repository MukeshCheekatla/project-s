CREATE TYPE "public"."company_type" AS ENUM('internal', 'client', 'prime_vendor', 'sub_vendor', 'staffing_partner', 'other');--> statement-breakpoint
CREATE TYPE "public"."mcp_role" AS ENUM('bsr', 'tr', 'consultant', 'seeker', 'registry_peer', 'operator', 'public');--> statement-breakpoint
CREATE TABLE "agentRun" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"actorId" text NOT NULL,
	"profile" text NOT NULL,
	"objective" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"toolCalls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"output" jsonb,
	"notes" text,
	"startedAt" timestamp DEFAULT now() NOT NULL,
	"finishedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "approvalRequest" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"requestedById" text NOT NULL,
	"actionType" text NOT NULL,
	"entityType" text NOT NULL,
	"entityId" text NOT NULL,
	"actionPayload" jsonb NOT NULL,
	"payloadHash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"approvedById" text,
	"approvedAt" timestamp,
	"rejectedReason" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auditLog" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"actorType" text NOT NULL,
	"actorId" text NOT NULL,
	"action" text NOT NULL,
	"entityType" text NOT NULL,
	"entityId" text,
	"beforeData" jsonb,
	"afterData" jsonb,
	"correlationId" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "communicationMessage" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"channel" text NOT NULL,
	"direction" text NOT NULL,
	"contactId" text,
	"consultantId" text,
	"submissionId" text,
	"campaignId" text,
	"subject" text,
	"body" text,
	"externalMessageId" text,
	"status" text DEFAULT 'sent' NOT NULL,
	"sentAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "company" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"name" text NOT NULL,
	"companyType" "company_type" DEFAULT 'other' NOT NULL,
	"website" text,
	"domain" text,
	"phone" text,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "companyContact" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"companyId" text,
	"firstName" text NOT NULL,
	"lastName" text,
	"email" text,
	"phone" text,
	"jobTitle" text,
	"contactType" text,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "companyRelationship" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"companyId" text NOT NULL,
	"relatedCompanyId" text NOT NULL,
	"relationshipType" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consultantResume" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"consultantId" text NOT NULL,
	"storageKey" text NOT NULL,
	"version" integer NOT NULL,
	"parsedData" jsonb NOT NULL,
	"isCurrent" boolean DEFAULT false NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consultantSkill" (
	"teamId" text NOT NULL,
	"consultantId" text NOT NULL,
	"skillId" text NOT NULL,
	"experienceYears" integer,
	"proficiency" text,
	CONSTRAINT "consultantSkill_consultantId_skillId_pk" PRIMARY KEY("consultantId","skillId")
);
--> statement-breakpoint
CREATE TABLE "marketingCampaign" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"name" text NOT NULL,
	"campaignType" text DEFAULT 'hotlist' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"approvedById" text,
	"approvedAt" timestamp,
	"payloadHash" text,
	"notes" text,
	"sentAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketingMessage" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"campaignId" text NOT NULL,
	"recipientId" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"externalId" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketingRecipient" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"campaignId" text NOT NULL,
	"consultantId" text,
	"contactId" text,
	"requirementId" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"sentAt" timestamp,
	"responseAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcpToken" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"userId" text NOT NULL,
	"tokenHash" text NOT NULL,
	"role" "mcp_role" NOT NULL,
	"label" text,
	"revokedAt" timestamp,
	"lastUsedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "mcpToken_tokenHash_unique" UNIQUE("tokenHash")
);
--> statement-breakpoint
CREATE TABLE "opsTask" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"title" text NOT NULL,
	"taskType" text DEFAULT 'followup' NOT NULL,
	"relatedEntityType" text,
	"relatedEntityId" text,
	"dueAt" timestamp,
	"status" text DEFAULT 'pending' NOT NULL,
	"assignedToId" text,
	"notes" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outboxEvent" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"eventType" text NOT NULL,
	"payload" jsonb NOT NULL,
	"idempotencyKey" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"lastError" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"processedAt" timestamp
);
--> statement-breakpoint
CREATE TABLE "placement" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"submissionId" text NOT NULL,
	"consultantId" text,
	"clientCompanyId" text,
	"vendorCompanyId" text,
	"startDate" timestamp,
	"endDate" timestamp,
	"billRate" integer,
	"payRate" integer,
	"partnerSplit" integer,
	"currency" text DEFAULT 'USD' NOT NULL,
	"rateUnit" text DEFAULT 'hour' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"extensionCount" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "placementInvoice" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"placementId" text NOT NULL,
	"invoiceNumber" text NOT NULL,
	"amount" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"issuedAt" timestamp,
	"paidAt" timestamp,
	"externalId" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provenanceEvent" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"actorId" text NOT NULL,
	"subjectType" text NOT NULL,
	"subjectId" text NOT NULL,
	"eventType" text NOT NULL,
	"payload" jsonb NOT NULL,
	"occurredAt" timestamp NOT NULL,
	"recordedAt" timestamp DEFAULT now() NOT NULL,
	"prevHash" text NOT NULL,
	"hash" text NOT NULL,
	"idempotencyKey" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rateRecord" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"consultantId" text,
	"companyId" text,
	"submissionId" text,
	"rateType" text NOT NULL,
	"amount" integer NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"rateUnit" text DEFAULT 'hour' NOT NULL,
	"effectiveFrom" timestamp,
	"effectiveUntil" timestamp,
	"note" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "requirementEvent" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"requirementId" text NOT NULL,
	"eventType" text NOT NULL,
	"previousData" jsonb,
	"newData" jsonb,
	"actorId" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "responseEvent" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"campaignId" text,
	"recipientId" text,
	"submissionId" text,
	"channel" text NOT NULL,
	"direction" text DEFAULT 'inbound' NOT NULL,
	"outcome" text DEFAULT 'neutral' NOT NULL,
	"body" text,
	"rawRef" text,
	"occurredAt" timestamp DEFAULT now() NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skill" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"name" text NOT NULL,
	"normalizedName" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "submissionEvent" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"submissionId" text NOT NULL,
	"previousStatus" text,
	"newStatus" text NOT NULL,
	"note" text,
	"actorId" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplyAuthorization" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"ownerId" text NOT NULL,
	"consultantId" text NOT NULL,
	"supplierCompanyId" text,
	"authorizedByContactId" text,
	"authorizationType" text NOT NULL,
	"scope" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"validFrom" timestamp,
	"validUntil" timestamp,
	"evidenceStorageKey" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflowRun" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"workflowName" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"input" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"output" jsonb,
	"error" text,
	"startedAt" timestamp DEFAULT now() NOT NULL,
	"finishedAt" timestamp
);
--> statement-breakpoint
ALTER TABLE "agentRun" ADD CONSTRAINT "agentRun_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvalRequest" ADD CONSTRAINT "approvalRequest_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvalRequest" ADD CONSTRAINT "approvalRequest_requestedById_user_id_fk" FOREIGN KEY ("requestedById") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvalRequest" ADD CONSTRAINT "approvalRequest_approvedById_user_id_fk" FOREIGN KEY ("approvedById") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auditLog" ADD CONSTRAINT "auditLog_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communicationMessage" ADD CONSTRAINT "communicationMessage_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communicationMessage" ADD CONSTRAINT "communicationMessage_contactId_companyContact_id_fk" FOREIGN KEY ("contactId") REFERENCES "public"."companyContact"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communicationMessage" ADD CONSTRAINT "communicationMessage_consultantId_candidate_id_fk" FOREIGN KEY ("consultantId") REFERENCES "public"."candidate"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communicationMessage" ADD CONSTRAINT "communicationMessage_submissionId_submission_id_fk" FOREIGN KEY ("submissionId") REFERENCES "public"."submission"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communicationMessage" ADD CONSTRAINT "communicationMessage_campaignId_marketingCampaign_id_fk" FOREIGN KEY ("campaignId") REFERENCES "public"."marketingCampaign"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company" ADD CONSTRAINT "company_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company" ADD CONSTRAINT "company_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companyContact" ADD CONSTRAINT "companyContact_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companyContact" ADD CONSTRAINT "companyContact_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companyContact" ADD CONSTRAINT "companyContact_companyId_company_id_fk" FOREIGN KEY ("companyId") REFERENCES "public"."company"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companyRelationship" ADD CONSTRAINT "companyRelationship_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companyRelationship" ADD CONSTRAINT "companyRelationship_companyId_company_id_fk" FOREIGN KEY ("companyId") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companyRelationship" ADD CONSTRAINT "companyRelationship_relatedCompanyId_company_id_fk" FOREIGN KEY ("relatedCompanyId") REFERENCES "public"."company"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultantResume" ADD CONSTRAINT "consultantResume_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultantResume" ADD CONSTRAINT "consultantResume_consultantId_candidate_id_fk" FOREIGN KEY ("consultantId") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultantSkill" ADD CONSTRAINT "consultantSkill_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultantSkill" ADD CONSTRAINT "consultantSkill_consultantId_candidate_id_fk" FOREIGN KEY ("consultantId") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consultantSkill" ADD CONSTRAINT "consultantSkill_skillId_skill_id_fk" FOREIGN KEY ("skillId") REFERENCES "public"."skill"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingCampaign" ADD CONSTRAINT "marketingCampaign_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingCampaign" ADD CONSTRAINT "marketingCampaign_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingCampaign" ADD CONSTRAINT "marketingCampaign_approvedById_user_id_fk" FOREIGN KEY ("approvedById") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingMessage" ADD CONSTRAINT "marketingMessage_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingMessage" ADD CONSTRAINT "marketingMessage_campaignId_marketingCampaign_id_fk" FOREIGN KEY ("campaignId") REFERENCES "public"."marketingCampaign"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingMessage" ADD CONSTRAINT "marketingMessage_recipientId_marketingRecipient_id_fk" FOREIGN KEY ("recipientId") REFERENCES "public"."marketingRecipient"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingRecipient" ADD CONSTRAINT "marketingRecipient_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingRecipient" ADD CONSTRAINT "marketingRecipient_campaignId_marketingCampaign_id_fk" FOREIGN KEY ("campaignId") REFERENCES "public"."marketingCampaign"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingRecipient" ADD CONSTRAINT "marketingRecipient_consultantId_candidate_id_fk" FOREIGN KEY ("consultantId") REFERENCES "public"."candidate"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingRecipient" ADD CONSTRAINT "marketingRecipient_contactId_companyContact_id_fk" FOREIGN KEY ("contactId") REFERENCES "public"."companyContact"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketingRecipient" ADD CONSTRAINT "marketingRecipient_requirementId_requirement_id_fk" FOREIGN KEY ("requirementId") REFERENCES "public"."requirement"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcpToken" ADD CONSTRAINT "mcpToken_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcpToken" ADD CONSTRAINT "mcpToken_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opsTask" ADD CONSTRAINT "opsTask_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opsTask" ADD CONSTRAINT "opsTask_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opsTask" ADD CONSTRAINT "opsTask_assignedToId_user_id_fk" FOREIGN KEY ("assignedToId") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outboxEvent" ADD CONSTRAINT "outboxEvent_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_submissionId_submission_id_fk" FOREIGN KEY ("submissionId") REFERENCES "public"."submission"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_consultantId_candidate_id_fk" FOREIGN KEY ("consultantId") REFERENCES "public"."candidate"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_clientCompanyId_company_id_fk" FOREIGN KEY ("clientCompanyId") REFERENCES "public"."company"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placement" ADD CONSTRAINT "placement_vendorCompanyId_company_id_fk" FOREIGN KEY ("vendorCompanyId") REFERENCES "public"."company"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placementInvoice" ADD CONSTRAINT "placementInvoice_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "placementInvoice" ADD CONSTRAINT "placementInvoice_placementId_placement_id_fk" FOREIGN KEY ("placementId") REFERENCES "public"."placement"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provenanceEvent" ADD CONSTRAINT "provenanceEvent_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rateRecord" ADD CONSTRAINT "rateRecord_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rateRecord" ADD CONSTRAINT "rateRecord_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rateRecord" ADD CONSTRAINT "rateRecord_consultantId_candidate_id_fk" FOREIGN KEY ("consultantId") REFERENCES "public"."candidate"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rateRecord" ADD CONSTRAINT "rateRecord_companyId_company_id_fk" FOREIGN KEY ("companyId") REFERENCES "public"."company"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rateRecord" ADD CONSTRAINT "rateRecord_submissionId_submission_id_fk" FOREIGN KEY ("submissionId") REFERENCES "public"."submission"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirementEvent" ADD CONSTRAINT "requirementEvent_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirementEvent" ADD CONSTRAINT "requirementEvent_requirementId_requirement_id_fk" FOREIGN KEY ("requirementId") REFERENCES "public"."requirement"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responseEvent" ADD CONSTRAINT "responseEvent_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responseEvent" ADD CONSTRAINT "responseEvent_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responseEvent" ADD CONSTRAINT "responseEvent_campaignId_marketingCampaign_id_fk" FOREIGN KEY ("campaignId") REFERENCES "public"."marketingCampaign"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responseEvent" ADD CONSTRAINT "responseEvent_recipientId_marketingRecipient_id_fk" FOREIGN KEY ("recipientId") REFERENCES "public"."marketingRecipient"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responseEvent" ADD CONSTRAINT "responseEvent_submissionId_submission_id_fk" FOREIGN KEY ("submissionId") REFERENCES "public"."submission"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill" ADD CONSTRAINT "skill_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissionEvent" ADD CONSTRAINT "submissionEvent_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissionEvent" ADD CONSTRAINT "submissionEvent_submissionId_submission_id_fk" FOREIGN KEY ("submissionId") REFERENCES "public"."submission"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplyAuthorization" ADD CONSTRAINT "supplyAuthorization_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplyAuthorization" ADD CONSTRAINT "supplyAuthorization_ownerId_user_id_fk" FOREIGN KEY ("ownerId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplyAuthorization" ADD CONSTRAINT "supplyAuthorization_consultantId_candidate_id_fk" FOREIGN KEY ("consultantId") REFERENCES "public"."candidate"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplyAuthorization" ADD CONSTRAINT "supplyAuthorization_supplierCompanyId_company_id_fk" FOREIGN KEY ("supplierCompanyId") REFERENCES "public"."company"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplyAuthorization" ADD CONSTRAINT "supplyAuthorization_authorizedByContactId_companyContact_id_fk" FOREIGN KEY ("authorizedByContactId") REFERENCES "public"."companyContact"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflowRun" ADD CONSTRAINT "workflowRun_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_run_team_started_idx" ON "agentRun" USING btree ("teamId","startedAt");--> statement-breakpoint
CREATE INDEX "approval_request_team_status_idx" ON "approvalRequest" USING btree ("teamId","status");--> statement-breakpoint
CREATE INDEX "audit_log_team_created_idx" ON "auditLog" USING btree ("teamId","createdAt");--> statement-breakpoint
CREATE INDEX "communication_message_team_contact_idx" ON "communicationMessage" USING btree ("teamId","contactId");--> statement-breakpoint
CREATE UNIQUE INDEX "communication_message_external_unique" ON "communicationMessage" USING btree ("teamId","externalMessageId") WHERE "communicationMessage"."externalMessageId" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "company_team_name_unique" ON "company" USING btree ("teamId","name");--> statement-breakpoint
CREATE UNIQUE INDEX "company_team_domain_unique" ON "company" USING btree ("teamId","domain") WHERE "company"."domain" is not null;--> statement-breakpoint
CREATE INDEX "company_team_type_idx" ON "company" USING btree ("teamId","companyType");--> statement-breakpoint
CREATE INDEX "company_contact_team_company_idx" ON "companyContact" USING btree ("teamId","companyId");--> statement-breakpoint
CREATE UNIQUE INDEX "company_contact_team_email_unique" ON "companyContact" USING btree ("teamId","email") WHERE "companyContact"."email" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "company_relationship_unique" ON "companyRelationship" USING btree ("teamId","companyId","relatedCompanyId","relationshipType");--> statement-breakpoint
CREATE INDEX "company_relationship_team_idx" ON "companyRelationship" USING btree ("teamId");--> statement-breakpoint
CREATE UNIQUE INDEX "consultant_resume_version_unique" ON "consultantResume" USING btree ("consultantId","version");--> statement-breakpoint
CREATE INDEX "consultant_resume_team_idx" ON "consultantResume" USING btree ("teamId");--> statement-breakpoint
CREATE INDEX "marketing_campaign_team_status_idx" ON "marketingCampaign" USING btree ("teamId","status");--> statement-breakpoint
CREATE INDEX "marketing_message_team_campaign_idx" ON "marketingMessage" USING btree ("teamId","campaignId");--> statement-breakpoint
CREATE INDEX "marketing_recipient_campaign_idx" ON "marketingRecipient" USING btree ("campaignId");--> statement-breakpoint
CREATE INDEX "mcp_token_team_idx" ON "mcpToken" USING btree ("teamId");--> statement-breakpoint
CREATE INDEX "ops_task_team_status_due_idx" ON "opsTask" USING btree ("teamId","status","dueAt");--> statement-breakpoint
CREATE UNIQUE INDEX "outbox_event_team_idempotency_unique" ON "outboxEvent" USING btree ("teamId","idempotencyKey");--> statement-breakpoint
CREATE UNIQUE INDEX "placement_team_submission_unique" ON "placement" USING btree ("teamId","submissionId");--> statement-breakpoint
CREATE INDEX "placement_team_status_end_idx" ON "placement" USING btree ("teamId","status","endDate");--> statement-breakpoint
CREATE UNIQUE INDEX "placement_invoice_team_number_unique" ON "placementInvoice" USING btree ("teamId","invoiceNumber");--> statement-breakpoint
CREATE UNIQUE INDEX "provenance_event_team_idempotency_unique" ON "provenanceEvent" USING btree ("teamId","idempotencyKey");--> statement-breakpoint
CREATE INDEX "provenance_event_team_subject_idx" ON "provenanceEvent" USING btree ("teamId","subjectType","subjectId","recordedAt");--> statement-breakpoint
CREATE INDEX "provenance_event_team_hash_idx" ON "provenanceEvent" USING btree ("teamId","hash");--> statement-breakpoint
CREATE INDEX "rate_record_team_type_idx" ON "rateRecord" USING btree ("teamId","rateType");--> statement-breakpoint
CREATE INDEX "requirement_event_requirement_idx" ON "requirementEvent" USING btree ("requirementId");--> statement-breakpoint
CREATE INDEX "response_event_team_campaign_idx" ON "responseEvent" USING btree ("teamId","campaignId");--> statement-breakpoint
CREATE UNIQUE INDEX "skill_team_normalized_unique" ON "skill" USING btree ("teamId","normalizedName");--> statement-breakpoint
CREATE INDEX "submission_event_submission_idx" ON "submissionEvent" USING btree ("submissionId");--> statement-breakpoint
CREATE INDEX "supply_authorization_team_consultant_idx" ON "supplyAuthorization" USING btree ("teamId","consultantId");--> statement-breakpoint
CREATE INDEX "supply_authorization_team_status_idx" ON "supplyAuthorization" USING btree ("teamId","status");--> statement-breakpoint
CREATE INDEX "workflow_run_team_name_idx" ON "workflowRun" USING btree ("teamId","workflowName");