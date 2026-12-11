ALTER TABLE "projects" ADD COLUMN "previews" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "preview_of" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "preview_number" integer;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_preview_of_projects_id_fk" FOREIGN KEY ("preview_of") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;