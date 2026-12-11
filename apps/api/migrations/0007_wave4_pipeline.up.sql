CREATE TABLE import_batches (
    id BIGSERIAL PRIMARY KEY,
    source_format TEXT NOT NULL CHECK (source_format IN ('txt', 'json', 'epub')),
    original_filename TEXT NOT NULL,
    byte_size BIGINT NOT NULL CHECK (byte_size >= 0),
    checksum_sha256 TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'previewed' CHECK (status IN ('previewed', 'committed', 'failed')),
    story_slug TEXT NOT NULL,
    story_title TEXT NOT NULL,
    author_name TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    total_items INTEGER NOT NULL DEFAULT 0,
    conflict_count INTEGER NOT NULL DEFAULT 0,
    committed_story_id BIGINT REFERENCES stories(id) ON DELETE SET NULL,
    created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    committed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    error_message TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    committed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE import_items (
    id BIGSERIAL PRIMARY KEY,
    batch_id BIGINT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
    sequence INTEGER NOT NULL CHECK (sequence > 0),
    chapter_number NUMERIC(10, 2) NOT NULL CHECK (chapter_number > 0),
    chapter_slug TEXT NOT NULL,
    title TEXT NOT NULL,
    content_body TEXT NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    checksum_sha256 TEXT NOT NULL,
    conflict_reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'conflict', 'imported', 'skipped')),
    committed_chapter_id BIGINT REFERENCES chapters(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (batch_id, sequence)
);

CREATE TABLE chapter_translations (
    id BIGSERIAL PRIMARY KEY,
    story_id BIGINT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    chapter_id BIGINT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    language TEXT NOT NULL CHECK (language IN ('vi', 'th', 'en')),
    source_title TEXT NOT NULL DEFAULT '',
    source_text TEXT NOT NULL,
    translated_title TEXT NOT NULL DEFAULT '',
    translated_text TEXT NOT NULL DEFAULT '',
    translator_source TEXT NOT NULL DEFAULT 'manual' CHECK (translator_source IN ('manual', 'agy_cli_local')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'needs_review', 'approved')),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    source_checksum TEXT NOT NULL,
    created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    approved_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (chapter_id, language)
);

CREATE TABLE tts_jobs (
    id BIGSERIAL PRIMARY KEY,
    story_id BIGINT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    chapter_id BIGINT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('synthetic', 'edge_tts', 'local_push', 'fpt_ai', 'google_cloud_tts')),
    voice TEXT NOT NULL,
    format TEXT NOT NULL DEFAULT 'wav' CHECK (format IN ('wav', 'mp3')),
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'ready', 'failed', 'canceled')),
    attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
    lease_owner TEXT,
    lease_expires_at TIMESTAMPTZ,
    idempotency_key TEXT NOT NULL UNIQUE,
    content_checksum TEXT NOT NULL,
    media_asset_id BIGINT REFERENCES media_assets(id) ON DELETE SET NULL,
    error_code TEXT NOT NULL DEFAULT '',
    error_message TEXT NOT NULL DEFAULT '',
    created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS import_batches_status_created_idx
    ON import_batches (status, created_at DESC);

CREATE INDEX IF NOT EXISTS import_items_batch_seq_idx
    ON import_items (batch_id, sequence);

CREATE INDEX IF NOT EXISTS chapter_translations_status_lang_updated_idx
    ON chapter_translations (status, language, updated_at DESC);

CREATE INDEX IF NOT EXISTS chapter_translations_story_chapter_idx
    ON chapter_translations (story_id, chapter_id);

CREATE INDEX IF NOT EXISTS tts_jobs_claim_idx
    ON tts_jobs (status, lease_expires_at, created_at ASC)
    WHERE status IN ('queued', 'running');

CREATE INDEX IF NOT EXISTS tts_jobs_story_chapter_created_idx
    ON tts_jobs (story_id, chapter_id, created_at DESC);
