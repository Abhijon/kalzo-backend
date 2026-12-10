-- AlterTable
ALTER TABLE "artist_profiles" ADD COLUMN IF NOT EXISTS "draft_step" INTEGER NOT NULL DEFAULT 1;
