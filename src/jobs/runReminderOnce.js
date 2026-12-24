// CLI helper: npm run remind:once
// Runs the same stuck-file check as the hourly cron job and prints a summary.

const { loadEnv } = require('../config/loadEnv');
loadEnv();

const { initializeDatabase } = require('../db/connection');
initializeDatabase();

const { runReminderCheck } = require('../services/reminderService');

const result = runReminderCheck();
console.log('Reminder check result:', JSON.stringify(result, null, 2));
