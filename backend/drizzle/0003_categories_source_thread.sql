ALTER TABLE "categories" ADD COLUMN "source_thread_id" bigint;--> statement-breakpoint
CREATE INDEX "categories_user_source_thread_idx" ON "categories" USING btree ("user_id","source_thread_id");--> statement-breakpoint
-- Until now thread_id also held topic ids of the group a file was uploaded from. Old rows don't
-- record which kind they hold. Private chats have no topics, so a private user's (user_id > 0)
-- thread_id is always a storage topic and stays. A group's (user_id < 0) value is treated as a
-- source topic. In the storage group's own namespace that is the same topic, and the code still
-- reaches it through source_thread_id. A storage topic made with /newcategory inside another group
-- loses its link: new files go to the General topic until the category gets a topic again.
UPDATE "categories" SET "source_thread_id" = "thread_id", "thread_id" = NULL WHERE "user_id" < 0 AND "thread_id" IS NOT NULL;
