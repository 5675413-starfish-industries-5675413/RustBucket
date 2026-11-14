CREATE TABLE IF NOT EXISTS logs (
  id TEXT PRIMARY KEY COLLATE BINARY NOT NULL,
  timestamp_ms INTEGER NOT NULL,
  service TEXT NOT NULL COLLATE BINARY,
  level TEXT NOT NULL CHECK (level IN ('debug', 'info', 'warn', 'error')),
  message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_time_id ON logs(timestamp_ms DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_logs_service_time_id ON logs(service, timestamp_ms DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_logs_level_time_id ON logs(level, timestamp_ms DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_logs_service_level_time_id ON logs(service, level, timestamp_ms DESC, id DESC);
PRAGMA user_version=1;
