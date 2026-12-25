export const MEETING_STATUS = {
  PENDING: "pending",
  SCHEDULED: "scheduled",
  DECLINED: "declined",
  CANCELLED: "cancelled",
  COMPLETED: "completed",
  SETUP_FAILED: "setup_failed",
} as const;

export type MeetingStatusValue = (typeof MEETING_STATUS)[keyof typeof MEETING_STATUS];

/** Shown to the frontend only — never stored. A request whose time passed without a reply. */
export const MEETING_DISPLAY_EXPIRED = "expired";

/** Calls that still hold a time slot for both participants. */
export const OPEN_MEETING_STATUSES: MeetingStatusValue[] = [
  MEETING_STATUS.PENDING,
  MEETING_STATUS.SCHEDULED,
  MEETING_STATUS.SETUP_FAILED,
];

export const MEETING_DURATIONS = [5, 15, 30, 45, 60] as const;
