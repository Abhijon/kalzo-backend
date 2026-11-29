-- Open booking + automated Razorpay refunds

DO $$ BEGIN
  CREATE TYPE "RefundStatus" AS ENUM ('none', 'partial_refunded', 'refunded', 'failed');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TYPE "BookingStatus_new" AS ENUM (
  'pending',
  'accepted',
  'rejected',
  'artist_unavailable',
  'arrived',
  'arrival_confirmed',
  'performing',
  'finished',
  'completed',
  'cancelled'
);

ALTER TABLE "bookings"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "BookingStatus_new"
    USING ("status"::text::"BookingStatus_new");

DROP TYPE "BookingStatus";
ALTER TYPE "BookingStatus_new" RENAME TO "BookingStatus";

ALTER TABLE "bookings"
  ALTER COLUMN "status" SET DEFAULT 'pending'::"BookingStatus";

ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "original_artist_profile_id" UUID,
  ADD COLUMN IF NOT EXISTS "reassigned_from_booking_id" UUID,
  ADD COLUMN IF NOT EXISTS "reassignment_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "reassigned_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "total_paid_inr" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "supplementary_order_id" TEXT,
  ADD COLUMN IF NOT EXISTS "supplementary_payment_id" TEXT,
  ADD COLUMN IF NOT EXISTS "supplementary_amount_inr" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "excess_amount_inr" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "pending_reassign_artist_id" UUID,
  ADD COLUMN IF NOT EXISTS "refund_status" "RefundStatus" NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS "refund_amount_inr" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "refund_razorpay_id" TEXT,
  ADD COLUMN IF NOT EXISTS "refund_processed_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "refund_error" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "bookings_supplementary_order_id_key"
  ON "bookings"("supplementary_order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "bookings_supplementary_payment_id_key"
  ON "bookings"("supplementary_payment_id");

CREATE INDEX IF NOT EXISTS "bookings_refund_status_idx" ON "bookings"("refund_status");
CREATE INDEX IF NOT EXISTS "bookings_event_date_idx" ON "bookings"("event_date");

UPDATE "bookings"
SET "total_paid_inr" = "amount_inr"
WHERE "payment_status" = 'paid' AND "total_paid_inr" = 0 AND "amount_inr" > 0;

CREATE UNIQUE INDEX IF NOT EXISTS "bookings_artist_date_single_active"
ON "bookings" ("artist_profile_id", "event_date")
WHERE status IN ('accepted', 'arrived', 'arrival_confirmed', 'performing', 'finished');
