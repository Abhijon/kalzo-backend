ALTER TABLE "chat_messages"
ADD COLUMN "image_path" TEXT;

ALTER TABLE "chat_messages"
ALTER COLUMN "body" DROP NOT NULL;
