CREATE TABLE "uptime_days" (
	"project_id" uuid NOT NULL,
	"day" text NOT NULL,
	"minutes_expected" integer DEFAULT 0 NOT NULL,
	"minutes_up" integer DEFAULT 0 NOT NULL,
	"checks" integer DEFAULT 0 NOT NULL,
	"live" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "uptime_days_project_id_day_pk" PRIMARY KEY("project_id","day")
);
--> statement-breakpoint
ALTER TABLE "uptime_days" ADD CONSTRAINT "uptime_days_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;