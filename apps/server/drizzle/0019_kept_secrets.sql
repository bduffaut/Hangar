CREATE TABLE "kept_secrets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"owner_id" uuid NOT NULL,
	"app_name" text NOT NULL,
	"key" text NOT NULL,
	"value_encrypted" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kept_secrets_ownerId_appName_key_unique" UNIQUE("owner_id","app_name","key")
);
--> statement-breakpoint
ALTER TABLE "kept_secrets" ADD CONSTRAINT "kept_secrets_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;