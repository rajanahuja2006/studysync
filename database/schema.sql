-- ============================================================
-- StudySync Database Schema
-- PostgreSQL - core StudySync tables plus shared room files
-- ============================================================

-- Drop tables if they exist (for clean re-runs)
DROP TABLE IF EXISTS focus_sessions CASCADE;
DROP TABLE IF EXISTS messages CASCADE;
DROP TABLE IF EXISTS room_members CASCADE;
DROP TABLE IF EXISTS rooms CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- ============================================================
-- TABLE 1: users
-- Stores all registered users with hashed passwords
-- ============================================================
CREATE TABLE users (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username    VARCHAR(50)  NOT NULL UNIQUE,
    email       VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT       NOT NULL,
    created_at  TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================================
-- TABLE 2: rooms
-- Each room is owned by one user
-- ============================================================
CREATE TABLE rooms (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name       VARCHAR(100) NOT NULL UNIQUE,
    owner_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================================
-- TABLE 3: room_members (junction table)
-- Users and rooms are many-to-many; this table links them.
-- ============================================================
CREATE TABLE room_members (
    room_id   UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    PRIMARY KEY (room_id, user_id)
);

-- ============================================================
-- TABLE 4: messages
-- Each message belongs to a room and a user
-- ============================================================
CREATE TABLE messages (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id    UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================================
-- TABLE 5: focus_sessions
-- Tracks how many minutes each user studied in a room
-- ============================================================
CREATE TABLE focus_sessions (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    room_id    UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    minutes    INTEGER NOT NULL DEFAULT 0,
    started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    ended_at   TIMESTAMP WITH TIME ZONE
);

-- ============================================================
-- TABLE 6: room_files
-- PDFs and study images shared with members of a room
-- ============================================================
CREATE TABLE room_files (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id       UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    original_name VARCHAR(255) NOT NULL,
    content_type  VARCHAR(100) NOT NULL,
    note          VARCHAR(160),
    file_data     BYTEA NOT NULL,
    size_bytes    INTEGER NOT NULL,
    created_at    TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================================
-- INDEXES for performance
-- ============================================================
CREATE INDEX idx_messages_room_id   ON messages(room_id);
CREATE INDEX idx_messages_user_id   ON messages(user_id);
CREATE INDEX idx_messages_created   ON messages(created_at DESC);
CREATE INDEX idx_focus_user_id      ON focus_sessions(user_id);
CREATE INDEX idx_focus_room_id      ON focus_sessions(room_id);
CREATE INDEX idx_room_members_user  ON room_members(user_id);
CREATE INDEX idx_room_members_room  ON room_members(room_id);
CREATE INDEX idx_room_files_room    ON room_files(room_id, created_at DESC);

-- ============================================================
-- Sample seed data (optional - for testing)
-- ============================================================
-- INSERT INTO users (username, email, password_hash)
-- VALUES ('alice', 'alice@example.com', '$2a$10$...hashed...');
