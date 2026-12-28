CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 0,
  term TEXT NOT NULL, meaning TEXT NOT NULL, language TEXT NOT NULL,
  example TEXT NOT NULL, translation TEXT NOT NULL,
  memory TEXT NOT NULL DEFAULT '{}',
  UNIQUE(term,language,meaning)
);
