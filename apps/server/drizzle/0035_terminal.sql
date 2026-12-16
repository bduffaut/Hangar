ALTER TABLE "cluster_computers" ADD COLUMN "terminal" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "cluster_computers" ADD COLUMN "kept" jsonb DEFAULT '[]'::jsonb NOT NULL;