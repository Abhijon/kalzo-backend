-- Optional customer profile/cover media paths and soft-delete support for Users
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ(6);
ALTER TABLE "customer_profiles" ADD COLUMN IF NOT EXISTS "photo_path" TEXT;
ALTER TABLE "customer_profiles" ADD COLUMN IF NOT EXISTS "art_photo_path" TEXT;
