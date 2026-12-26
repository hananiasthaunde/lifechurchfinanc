-- Apenas BOARD. Não aplicar à DB financeira.
CREATE TABLE messages (
 id INTEGER PRIMARY KEY, church TEXT NOT NULL, author TEXT NOT NULL CHECK(author IN ('grace','seline')),
 body TEXT NOT NULL, parent INTEGER, created INTEGER NOT NULL DEFAULT(unixepoch()), read_at INTEGER,
 UNIQUE(church,id), FOREIGN KEY(church,parent) REFERENCES messages(church,id)
) STRICT;
CREATE INDEX inbox ON messages(church,id);
CREATE TABLE audit (
 id INTEGER PRIMARY KEY, church TEXT NOT NULL, actor TEXT NOT NULL, agent TEXT NOT NULL,
 tool TEXT NOT NULL, summary TEXT NOT NULL, result TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch())
) STRICT;
CREATE TABLE approvals (
 id TEXT PRIMARY KEY, church TEXT NOT NULL, actor TEXT NOT NULL, agent TEXT NOT NULL,
 tool TEXT NOT NULL, digest TEXT NOT NULL, expires INTEGER NOT NULL, approved_by TEXT, used INTEGER
) STRICT;
