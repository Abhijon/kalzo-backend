-- Repair: an early partial run created support_ticket_activities with camelCase
-- "fromStatus" / "toStatus" (toStatus NOT NULL). The schema maps to snake_case
-- from_status / to_status, so inserts left "toStatus" NULL and failed (P2011).
-- Copy any old values across, drop the camelCase columns, and make to_status
-- NOT NULL to match the Prisma schema. Safe to run when the old columns are absent.

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'support_ticket_activities'
      AND column_name = 'toStatus'
  ) THEN
    UPDATE "support_ticket_activities"
      SET "to_status" = COALESCE("to_status", "toStatus");
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'support_ticket_activities'
      AND column_name = 'fromStatus'
  ) THEN
    UPDATE "support_ticket_activities"
      SET "from_status" = COALESCE("from_status", "fromStatus");
  END IF;
END $$;

ALTER TABLE "support_ticket_activities" DROP COLUMN IF EXISTS "toStatus";
ALTER TABLE "support_ticket_activities" DROP COLUMN IF EXISTS "fromStatus";
ALTER TABLE "support_ticket_activities" ALTER COLUMN "to_status" SET NOT NULL;
