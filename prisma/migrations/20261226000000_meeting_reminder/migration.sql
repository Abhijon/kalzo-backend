-- When the "call starts soon" push was sent (or skipped), so it goes out only once.
ALTER TABLE "meetings" ADD COLUMN IF NOT EXISTS "reminder_sent_at" TIMESTAMPTZ(6);
