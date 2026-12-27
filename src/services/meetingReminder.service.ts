import {
  REMINDER_LEAD_MS,
  completeFinishedMeetings,
  nextMeetingEndAt,
  nextReminderEventAt,
  sendDueReminders,
} from "./meeting.service";

/**
 * Sends call reminders and marks finished calls completed.
 * Sleeps until the next reminder or call end is due instead of polling every minute, so the
 * database can still scale to zero. This cap is only a safety net.
 */
const MAX_SLEEP_MS = 30 * 60_000;
const RETRY_MS = 60_000;

let timer: NodeJS.Timeout | null = null;
let running = false;
let rerun = false;

async function run() {
  if (running) {
    rerun = true;
    return;
  }
  running = true;
  let delay = RETRY_MS;
  try {
    await sendDueReminders();
    const completed = await completeFinishedMeetings();
    if (completed) console.log(`[meeting-reminder] ${completed} finished call(s) marked completed`);

    const [nextStart, nextEnd] = await Promise.all([nextReminderEventAt(), nextMeetingEndAt()]);
    const wakeAt = Math.min(
      nextStart ? nextStart.getTime() - REMINDER_LEAD_MS : Infinity,
      nextEnd ? nextEnd.getTime() : Infinity,
    );
    delay = Math.min(Math.max(wakeAt - Date.now(), 1_000), MAX_SLEEP_MS);
  } catch (err) {
    console.error("[meeting-reminder] failed, retrying in 1 min:", err);
  } finally {
    running = false;
  }
  if (rerun) {
    rerun = false;
    delay = 0;
  }
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void run(), delay);
}

/** Call once at startup, and again whenever a call is confirmed (it may be the next one due). */
export function refreshMeetingReminders() {
  void run();
}
