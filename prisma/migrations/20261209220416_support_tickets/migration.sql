/*
  Warnings:

  - You are about to drop the column `from_status` on the `support_ticket_activities` table. All the data in the column will be lost.
  - You are about to drop the column `to_status` on the `support_ticket_activities` table. All the data in the column will be lost.
  - Added the required column `toStatus` to the `support_ticket_activities` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "support_ticket_activities" DROP COLUMN "from_status",
DROP COLUMN "to_status",
ADD COLUMN     "fromStatus" "SupportTicketStatus",
ADD COLUMN     "toStatus" "SupportTicketStatus" NOT NULL;

-- AlterTable
ALTER TABLE "support_tickets" ALTER COLUMN "updated_at" DROP DEFAULT;
