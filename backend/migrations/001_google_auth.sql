-- ==============================================================================
-- Migração 001: Suporte a Login com Google (OAuth / Google Identity Services)
-- Torna password_hash e salt opcionais e adiciona google_id e avatar_url
-- ==============================================================================

PRAGMA defer_foreign_keys = ON;

CREATE TABLE users_new (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL COLLATE NOCASE,
    name TEXT,
    password_hash TEXT,
    salt TEXT,
    google_id TEXT UNIQUE,
    avatar_url TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO users_new (id, email, name, password_hash, salt, created_at, updated_at)
SELECT id, email, name, password_hash, salt, created_at, updated_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id);

PRAGMA defer_foreign_keys = OFF;
