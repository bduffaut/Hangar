ALTER TABLE "projects" ADD COLUMN "track_visitors" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "visitors_site_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_visitorsSiteId_unique" UNIQUE("visitors_site_id");