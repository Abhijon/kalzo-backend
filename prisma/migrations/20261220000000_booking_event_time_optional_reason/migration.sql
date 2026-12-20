-- Make customer_profiles.reason_for_booking default empty & add nullable bookings.event_time
ALTER TABLE "customer_profiles" ALTER COLUMN "reason_for_booking" SET DEFAULT '';
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "event_time" TEXT;
