-- Store non-destructive normalized 16:9 focal framing coordinates `{ x, y, w, h }`
-- for an Artist's Art Photograph so the full original artwork remains intact on S3.
ALTER TABLE "artist_profiles" ADD COLUMN IF NOT EXISTS "art_photo_frame" JSONB;
