/**
 * retention.js — Scheduled Data Retention Cleanup (180-day default)
 *
 * Purges messages (and their uploaded crop photos on disk) older than
 * RETENTION_DAYS while keeping farmer profile records intact.
 *
 * Usage:
 *   node scripts/retention.js
 *   RETENTION_DAYS=90 node scripts/retention.js
 */

import 'dotenv/config';
import fs from 'fs';
import { initDatabase, purgeExpiredData } from '../database.js';

const retentionDays = parseInt(process.env.RETENTION_DAYS || '180', 10);

initDatabase();
const result = purgeExpiredData(retentionDays);

let deletedFiles = 0;
for (const imgPath of result.imagePaths) {
  if (imgPath && fs.existsSync(imgPath)) {
    try {
      fs.unlinkSync(imgPath);
      deletedFiles++;
    } catch { /* ignore unlink error */ }
  }
}

console.log(
  `🧹 Retention cleanup (${result.retentionDays}d): ` +
  `${result.deletedMessages} messages, ${result.deletedConversations} conversations, ` +
  `${deletedFiles} image files removed.`
);
