// node-cron job: checks for stuck files once at server start and then every hour.
// The schedule can be changed with REMINDER_CRON in .env (default: "0 * * * *").

const cron = require('node-cron');
const { REMINDER_CRON } = require('../config/config');
const { runReminderCheck } = require('../services/reminderService');

let scheduledTask = null;

function executeReminderCheck(label = 'scheduled') {
  try {
    const result = runReminderCheck();
    console.log(
      `[reminder:${label}] stuck=${result.stuckCount} reminded=${result.remindedRequests} notifications=${result.notificationsCreated} skipped=${result.skippedRecent}`
    );
    return result;
  } catch (err) {
    console.error(`[reminder:${label}] failed:`, err);
    return null;
  }
}

function startReminderJob() {
  // Once at server start.
  executeReminderCheck('startup');

  if (!cron.validate(REMINDER_CRON)) {
    console.error(`[reminder] Invalid REMINDER_CRON expression: "${REMINDER_CRON}". Scheduler not started.`);
    return null;
  }

  if (scheduledTask) {
    scheduledTask.stop();
  }

  scheduledTask = cron.schedule(REMINDER_CRON, () => executeReminderCheck('hourly'));
  console.log(`[reminder] scheduler started (${REMINDER_CRON})`);
  return scheduledTask;
}

function stopReminderJob() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

module.exports = { startReminderJob, stopReminderJob, executeReminderCheck };
