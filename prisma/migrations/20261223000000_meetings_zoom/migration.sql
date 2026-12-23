-- Zoom video calls between a conversation's patron and artist.

-- CreateEnum
CREATE TYPE "MeetingStatus" AS ENUM ('pending', 'scheduled', 'declined', 'cancelled', 'completed', 'setup_failed');

-- CreateTable
CREATE TABLE "meetings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "event_at" TIMESTAMPTZ(6) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "status" "MeetingStatus" NOT NULL DEFAULT 'pending',
    "recording_consent" BOOLEAN NOT NULL DEFAULT false,
    "zoom_meeting_id" TEXT,
    "join_url" TEXT,
    "passcode" TEXT,
    "setup_error" TEXT,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "meetings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "meetings_zoom_meeting_id_key" ON "meetings"("zoom_meeting_id");

-- CreateIndex
CREATE INDEX "meetings_conversation_id_event_at_idx" ON "meetings"("conversation_id", "event_at");

-- CreateIndex
CREATE INDEX "meetings_status_event_at_idx" ON "meetings"("status", "event_at");

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
