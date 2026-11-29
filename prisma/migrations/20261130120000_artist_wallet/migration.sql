-- Kalzo service fee on bookings + artist wallet ledger / withdraw requests

ALTER TABLE "bookings"
  ADD COLUMN IF NOT EXISTS "platform_fee_inr" INTEGER NOT NULL DEFAULT 0;

DO $$ BEGIN
  CREATE TYPE "WalletWithdrawStatus" AS ENUM ('pending', 'approved', 'rejected', 'paid');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "artist_wallets" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "artist_profile_id" UUID NOT NULL,
  "available_inr" INTEGER NOT NULL DEFAULT 0,
  "total_earned_inr" INTEGER NOT NULL DEFAULT 0,
  "total_withdrawn_inr" INTEGER NOT NULL DEFAULT 0,
  "pending_withdraw_inr" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "artist_wallets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "artist_wallets_artist_profile_id_key"
  ON "artist_wallets"("artist_profile_id");

CREATE TABLE IF NOT EXISTS "artist_wallet_earnings" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "artist_profile_id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "customer_user_id" UUID NOT NULL,
  "customer_name" TEXT NOT NULL DEFAULT '',
  "event_date" DATE NOT NULL,
  "booking_amount_inr" INTEGER NOT NULL,
  "platform_fee_inr" INTEGER NOT NULL DEFAULT 0,
  "advance_inr" INTEGER NOT NULL,
  "balance_inr" INTEGER NOT NULL,
  "credited_inr" INTEGER NOT NULL DEFAULT 0,
  "advance_credited_at" TIMESTAMPTZ(6),
  "balance_credited_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "artist_wallet_earnings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "artist_wallet_earnings_booking_id_key"
  ON "artist_wallet_earnings"("booking_id");
CREATE INDEX IF NOT EXISTS "artist_wallet_earnings_artist_profile_id_idx"
  ON "artist_wallet_earnings"("artist_profile_id");
CREATE INDEX IF NOT EXISTS "artist_wallet_earnings_customer_user_id_idx"
  ON "artist_wallet_earnings"("customer_user_id");
CREATE INDEX IF NOT EXISTS "artist_wallet_earnings_created_at_idx"
  ON "artist_wallet_earnings"("created_at");

CREATE TABLE IF NOT EXISTS "wallet_withdraw_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "artist_profile_id" UUID NOT NULL,
  "amount_inr" INTEGER NOT NULL,
  "status" "WalletWithdrawStatus" NOT NULL DEFAULT 'pending',
  "admin_remark" TEXT,
  "reviewed_by_user_id" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "paid_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "wallet_withdraw_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "wallet_withdraw_requests_artist_profile_id_idx"
  ON "wallet_withdraw_requests"("artist_profile_id");
CREATE INDEX IF NOT EXISTS "wallet_withdraw_requests_status_idx"
  ON "wallet_withdraw_requests"("status");
CREATE INDEX IF NOT EXISTS "wallet_withdraw_requests_created_at_idx"
  ON "wallet_withdraw_requests"("created_at");

DO $$ BEGIN
  ALTER TABLE "artist_wallets"
    ADD CONSTRAINT "artist_wallets_artist_profile_id_fkey"
    FOREIGN KEY ("artist_profile_id") REFERENCES "artist_profiles"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "artist_wallet_earnings"
    ADD CONSTRAINT "artist_wallet_earnings_artist_profile_id_fkey"
    FOREIGN KEY ("artist_profile_id") REFERENCES "artist_profiles"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "artist_wallet_earnings"
    ADD CONSTRAINT "artist_wallet_earnings_booking_id_fkey"
    FOREIGN KEY ("booking_id") REFERENCES "bookings"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "wallet_withdraw_requests"
    ADD CONSTRAINT "wallet_withdraw_requests_artist_profile_id_fkey"
    FOREIGN KEY ("artist_profile_id") REFERENCES "artist_profiles"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
