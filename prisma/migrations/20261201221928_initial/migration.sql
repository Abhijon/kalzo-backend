-- AlterTable
ALTER TABLE "artist_wallet_earnings" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "artist_wallets" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "wallet_withdraw_requests" ALTER COLUMN "updated_at" DROP DEFAULT;
