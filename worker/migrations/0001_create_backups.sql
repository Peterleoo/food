CREATE TABLE IF NOT EXISTS backups (
  sync_id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_backups_updated_at ON backups(updated_at);
