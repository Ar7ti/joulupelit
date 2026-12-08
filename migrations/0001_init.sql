-- Every saved result (the boards show the best 10 per game).
CREATE TABLE scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game TEXT NOT NULL,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  extra INTEGER NOT NULL DEFAULT 0,
  session TEXT NOT NULL UNIQUE,      -- run token nonce: one result per run
  ip TEXT NOT NULL,                  -- salted hash, only for rate limits
  created INTEGER NOT NULL
);
CREATE INDEX scores_board ON scores (game, score DESC, created ASC);
CREATE INDEX scores_ip ON scores (ip, created);

-- Wrong admin keys, for the lockout.
CREATE TABLE admin_fails (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX admin_fails_ip ON admin_fails (ip, at);
