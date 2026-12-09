CREATE TABLE "address_samples" (
	"project_id" uuid NOT NULL,
	"hostname" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"live" boolean NOT NULL,
	"response_ms" integer,
	CONSTRAINT "address_samples_project_id_hostname_at_pk" PRIMARY KEY("project_id","hostname","at")
);
--> statement-breakpoint
CREATE TABLE "app_samples" (
	"project_id" uuid NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"cpu_percent" real NOT NULL,
	"memory_bytes" bigint NOT NULL,
	CONSTRAINT "app_samples_project_id_at_pk" PRIMARY KEY("project_id","at")
);
--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "deploying_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "address_samples" ADD CONSTRAINT "address_samples_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_samples" ADD CONSTRAINT "app_samples_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;