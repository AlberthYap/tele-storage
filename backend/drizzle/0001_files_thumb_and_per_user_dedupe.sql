DROP INDEX "files_file_unique_id_uidx";--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "thumb_file_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "files_user_file_unique_id_uidx" ON "files" USING btree ("user_id","file_unique_id");