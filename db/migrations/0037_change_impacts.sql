ALTER TABLE "ai_work"."tasks" ALTER COLUMN "product_item_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_work"."tasks" ADD COLUMN "change_request_id" uuid;