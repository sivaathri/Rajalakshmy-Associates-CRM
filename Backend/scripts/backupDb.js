/**
 * Automated MySQL Backup Script for Rajalakshmy Associates CRM
 *
 * Usage:
 *   node Backend/scripts/backupDb.js
 *
 * Schedule daily via:
 *   - Windows Task Scheduler: node "F:\path\to\Backend\scripts\backupDb.js"
 *   - Linux cron (02:00 AM daily): 0 2 * * * /usr/bin/node /path/to/Backend/scripts/backupDb.js >> /var/log/crm-backup.log 2>&1
 *
 * Optional env vars (Backend/.env):
 *   BACKUP_DIR=./backups
 *   BACKUP_RETENTION_DAYS=14
 *   MYSQLDUMP_PATH=mysqldump
 */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '../.env') });

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = String(process.env.DB_PORT || '3306');
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_NAME = process.env.DB_NAME || 'rajalakshmy_crm';
const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR || path.join(__dirname, '../backups'));
const RETENTION_DAYS = Math.max(1, parseInt(process.env.BACKUP_RETENTION_DAYS || '14', 10) || 14);
const MYSQLDUMP_BIN = process.env.MYSQLDUMP_PATH || 'mysqldump';

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function getTimestamp() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}_${pad(ist.getUTCHours())}-${pad(ist.getUTCMinutes())}-${pad(ist.getUTCSeconds())}`;
}

function pruneOldBackups(dir, retentionDays) {
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const files = fs.readdirSync(dir);
  let removed = 0;
  for (const file of files) {
    if (!file.endsWith('.sql') || !file.startsWith(`${DB_NAME}_`)) continue;
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat.mtimeMs < cutoffMs) {
      fs.unlinkSync(fullPath);
      removed += 1;
    }
  }
  return removed;
}

function runBackup() {
  ensureDir(BACKUP_DIR);
  const outFile = path.join(BACKUP_DIR, `${DB_NAME}_${getTimestamp()}.sql`);
  const args = [
    `--host=${DB_HOST}`,
    `--port=${DB_PORT}`,
    `--user=${DB_USER}`,
    '--single-transaction',
    '--routines',
    '--triggers',
    '--default-character-set=utf8mb4',
    `--result-file=${outFile}`,
    DB_NAME
  ];

  const env = { ...process.env };
  if (DB_PASSWORD) {
    env.MYSQL_PWD = DB_PASSWORD;
  }

  console.log(`[Backup] Starting mysqldump for "${DB_NAME}" -> ${outFile}`);
  execFile(MYSQLDUMP_BIN, args, { env }, (error, _stdout, stderr) => {
    if (error) {
      console.error('[Backup] Failed:', error.message);
      if (stderr) console.error('[Backup] stderr:', stderr);
      if (fs.existsSync(outFile) && fs.statSync(outFile).size === 0) {
        fs.unlinkSync(outFile);
      }
      process.exit(1);
    }
    const sizeBytes = fs.existsSync(outFile) ? fs.statSync(outFile).size : 0;
    const removed = pruneOldBackups(BACKUP_DIR, RETENTION_DAYS);
    console.log(`[Backup] Complete (${(sizeBytes / 1024).toFixed(1)} KB). Pruned ${removed} backup(s) older than ${RETENTION_DAYS} days.`);
  });
}

if (require.main === module) {
  runBackup();
}

module.exports = { runBackup };
