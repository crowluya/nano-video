CREATE TABLE "ad_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"target_key" text NOT NULL,
	"provider" text NOT NULL,
	"provider_model" text NOT NULL,
	"provider_task_id" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"idempotency_key" text NOT NULL,
	"credits_charged" integer DEFAULT 0 NOT NULL,
	"credit_log_id" uuid,
	"refunded" boolean DEFAULT false NOT NULL,
	"input_json" jsonb NOT NULL,
	"result_json" jsonb,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"lease_until" timestamp with time zone,
	CONSTRAINT "ad_jobs_provider_task_id_unique" UNIQUE("provider_task_id"),
	CONSTRAINT "ad_jobs_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "ad_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"target_duration_seconds" integer NOT NULL,
	"end_card_seconds" integer DEFAULT 4 NOT NULL,
	"aspect_ratio" text NOT NULL,
	"resolution" text NOT NULL,
	"language" text NOT NULL,
	"product_profile_json" jsonb NOT NULL,
	"storyboard_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"timeline_config_json" jsonb NOT NULL,
	"export_count" integer DEFAULT 0 NOT NULL,
	"latest_export_url" text,
	"parent_project_id" uuid,
	"revision" integer DEFAULT 0 NOT NULL,
	"planned_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ad_duration" CHECK ("ad_projects"."target_duration_seconds" between 15 and 120 and "ad_projects"."end_card_seconds" between 0 and 4)
);
--> statement-breakpoint
ALTER TABLE "ad_jobs" ADD CONSTRAINT "ad_jobs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_jobs" ADD CONSTRAINT "ad_jobs_project_id_ad_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."ad_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_jobs" ADD CONSTRAINT "ad_jobs_credit_log_id_credit_logs_id_fk" FOREIGN KEY ("credit_log_id") REFERENCES "public"."credit_logs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_projects" ADD CONSTRAINT "ad_projects_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ad_jobs_user" ON "ad_jobs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "ad_target" ON "ad_jobs" USING btree ("project_id","kind","target_key");--> statement-breakpoint
CREATE INDEX "ad_pending" ON "ad_jobs" USING btree ("status","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ad_active" ON "ad_jobs" USING btree ("project_id","kind","target_key") WHERE "ad_jobs"."completed_at" is null;--> statement-breakpoint
CREATE INDEX "ad_owner" ON "ad_projects" USING btree ("user_id","updated_at");