-- Multi-media attachments for chat messages (JSON array of { path, mime })
ALTER TABLE "chat_messages"
ADD COLUMN IF NOT EXISTS "media_items" JSONB;
