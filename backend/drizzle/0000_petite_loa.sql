CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" bigint NOT NULL,
	"name" text NOT NULL,
	"thread_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "file_tags" (
	"file_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "file_tags_file_id_tag_id_pk" PRIMARY KEY("file_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" bigint NOT NULL,
	"file_name" text NOT NULL,
	"file_type" text,
	"mime_type" text,
	"file_size" bigint DEFAULT 0 NOT NULL,
	"file_id" text NOT NULL,
	"file_unique_id" text NOT NULL,
	"storage_chat_id" text,
	"storage_message_id" bigint,
	"original_chat_id" text,
	"original_message_id" bigint,
	"category_id" uuid,
	"caption" text,
	"event_date" date,
	"is_favorite" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" bigint NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seen_updates" (
	"update_id" bigint PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "file_tags" ADD CONSTRAINT "file_tags_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_tags" ADD CONSTRAINT "file_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_user_name_uidx" ON "categories" USING btree ("user_id","name");--> statement-breakpoint
CREATE INDEX "categories_user_thread_idx" ON "categories" USING btree ("user_id","thread_id");--> statement-breakpoint
CREATE INDEX "file_tags_tag_id_idx" ON "file_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE INDEX "files_user_id_idx" ON "files" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "files_category_id_idx" ON "files" USING btree ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "files_file_unique_id_uidx" ON "files" USING btree ("file_unique_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tags_user_name_uidx" ON "tags" USING btree ("user_id","name");