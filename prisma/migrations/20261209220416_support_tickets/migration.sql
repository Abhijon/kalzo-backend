-- Intentionally empty.
-- This migration previously tried to ALTER support_ticket_activities before the
-- tables existed (failed with 42P01). Table creation is handled by
-- 20261210120000_support_tickets.
SELECT 1;
