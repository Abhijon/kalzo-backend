ALTER TABLE "conversations"
ADD COLUMN "customer_last_seen_at" TIMESTAMPTZ(6),
ADD COLUMN "artist_last_seen_at" TIMESTAMPTZ(6);
