CREATE TABLE IF NOT EXISTS messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 created INTEGER NOT NULL,
 nickname TEXT NOT NULL,
 email TEXT NOT NULL,
 ip TEXT NOT NULL,
 message TEXT NOT NULL,
 visible INTEGER NOT NULL DEFAULT 0,
 bucket TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS visible_messages ON messages(visible,id);
CREATE INDEX IF NOT EXISTS recent_submissions ON messages(bucket,created);
CREATE INDEX IF NOT EXISTS by_time ON messages(created);
