-- Repair: support_ticket_activities may exist from an earlier partial run
-- without these columns. Idempotent.
ALTER TABLE "support_ticket_activities" ADD COLUMN IF NOT EXISTS "actor_user_id" UUID;
ALTER TABLE "support_ticket_activities" ADD COLUMN IF NOT EXISTS "from_status" "SupportTicketStatus";
ALTER TABLE "support_ticket_activities" ADD COLUMN IF NOT EXISTS "to_status" "SupportTicketStatus";
ALTER TABLE "support_ticket_activities" ADD COLUMN IF NOT EXISTS "label" TEXT;
ALTER TABLE "support_ticket_activities" ADD COLUMN IF NOT EXISTS "reason" TEXT;
ALTER TABLE "support_ticket_activities" ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;
