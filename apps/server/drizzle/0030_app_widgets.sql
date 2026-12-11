CREATE TABLE "app_widgets" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"token_sealed" text NOT NULL,
	"entities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_widgets" ADD CONSTRAINT "app_widgets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;