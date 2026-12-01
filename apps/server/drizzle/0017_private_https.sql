ALTER TABLE "projects" ADD COLUMN "https_port" integer;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_httpsPort_unique" UNIQUE("https_port");