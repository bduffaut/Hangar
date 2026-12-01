ALTER TABLE "app_volumes" ADD COLUMN "library_id" uuid;--> statement-breakpoint
ALTER TABLE "libraries" ADD COLUMN "storage" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app_volumes" ADD CONSTRAINT "app_volumes_library_id_libraries_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."libraries"("id") ON DELETE restrict ON UPDATE no action;