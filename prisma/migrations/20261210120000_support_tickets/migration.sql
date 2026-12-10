-- Support tickets and activity trail

DO $$ BEGIN
  CREATE TYPE "SupportTicketStatus" AS ENUM ('pending', 'resolved');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "support_tickets" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "number" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "booking_id" UUID,
  "category" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "status" "SupportTicketStatus" NOT NULL DEFAULT 'pending',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "support_tickets_number_key"
  ON "support_tickets"("number");
CREATE INDEX IF NOT EXISTS "support_tickets_user_id_idx"
  ON "support_tickets"("user_id");
CREATE INDEX IF NOT EXISTS "support_tickets_status_idx"
  ON "support_tickets"("status");
CREATE INDEX IF NOT EXISTS "support_tickets_created_at_idx"
  ON "support_tickets"("created_at");

CREATE TABLE IF NOT EXISTS "support_ticket_activities" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "ticket_id" UUID NOT NULL,
  "actor_user_id" UUID,
  "from_status" "SupportTicketStatus",
  "to_status" "SupportTicketStatus" NOT NULL,
  "label" TEXT NOT NULL,
  "reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_ticket_activities_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "support_ticket_activities_ticket_id_idx"
  ON "support_ticket_activities"("ticket_id");
CREATE INDEX IF NOT EXISTS "support_ticket_activities_created_at_idx"
  ON "support_ticket_activities"("created_at");

DO $$ BEGIN
  ALTER TABLE "support_tickets"
    ADD CONSTRAINT "support_tickets_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "support_ticket_activities"
    ADD CONSTRAINT "support_ticket_activities_ticket_id_fkey"
    FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "support_ticket_activities"
    ADD CONSTRAINT "support_ticket_activities_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;