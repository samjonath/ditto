/**
 * SQL migrations, applied in order by src/db/migrate.ts and recorded in schema_migrations.
 * Kept as strings so the bundled build needs no extra files. Never edit an applied migration;
 * append a new one.
 */
export const migrations: { id: string; sql: string }[] = [
  {
    id: "001_init",
    sql: /* sql */ `
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE documents (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title              text NOT NULL,
  current_version_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX documents_user_idx ON documents(user_id);

CREATE TABLE document_versions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id         uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version_no          integer NOT NULL,
  filename            text NOT NULL,
  mime                text NOT NULL,
  size_bytes          integer NOT NULL,
  sha256              text NOT NULL,
  page_count          integer,
  status              text NOT NULL DEFAULT 'queued'
                      CHECK (status IN ('queued','parsing','embedding','summarizing','ready','failed')),
  progress            integer NOT NULL DEFAULT 0,
  error               text,
  summary             text,
  suggested_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at          timestamptz NOT NULL DEFAULT now(),
  ready_at            timestamptz,
  UNIQUE (document_id, version_no)
);
CREATE INDEX document_versions_user_idx ON document_versions(user_id);

ALTER TABLE documents
  ADD CONSTRAINT documents_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES document_versions(id) ON DELETE SET NULL;

CREATE TABLE version_files (
  version_id uuid PRIMARY KEY REFERENCES document_versions(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bytes      bytea NOT NULL
);

CREATE TABLE pages (
  version_id uuid NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page_no    integer NOT NULL,
  markdown   text NOT NULL,
  PRIMARY KEY (version_id, page_no)
);

CREATE TABLE chunks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_id  uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_id   uuid NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
  ord          integer NOT NULL,
  page_start   integer NOT NULL,
  page_end     integer NOT NULL,
  heading_path text NOT NULL DEFAULT '',
  content      text NOT NULL,
  token_count  integer NOT NULL,
  embedding    vector(1024),
  tsv          tsvector GENERATED ALWAYS AS (to_tsvector('english', heading_path || ' ' || content)) STORED,
  UNIQUE (version_id, ord)
);
-- Retrieval is always scoped to one user, so an exact (non-ANN) vector scan over that
-- user's chunks is fast at this scale and avoids HNSW post-filtering recall loss.
CREATE INDEX chunks_user_idx ON chunks(user_id, version_id);
CREATE INDEX chunks_tsv_idx ON chunks USING gin(tsv);

CREATE TABLE jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version_id   uuid NOT NULL UNIQUE REFERENCES document_versions(id) ON DELETE CASCADE,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','done','failed')),
  attempts     integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  next_run_at  timestamptz NOT NULL DEFAULT now(),
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_pick_idx ON jobs(status, next_run_at);

CREATE TABLE chats (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      text NOT NULL DEFAULT 'New chat',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chats_user_idx ON chats(user_id, updated_at DESC);

CREATE TABLE messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id     uuid NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('user','assistant')),
  content     text NOT NULL,
  -- assistant: { segments: [{text, citations:[...]}], status: 'answered'|'not_found'|'error' }
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- documents this message was derived from; used to redact on delete (D-010)
  document_ids uuid[] NOT NULL DEFAULT '{}',
  redacted    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_chat_idx ON messages(chat_id, created_at);
CREATE INDEX messages_docs_idx ON messages USING gin(document_ids);

CREATE TABLE usage_events (
  id            bigserial PRIMARY KEY,
  user_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  vendor        text NOT NULL CHECK (vendor IN ('anthropic','voyage')),
  model         text NOT NULL,
  kind          text NOT NULL,
  input_tokens  integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cost_usd      numeric(12,6) NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX usage_events_month_idx ON usage_events(vendor, created_at);
CREATE INDEX usage_events_user_idx ON usage_events(user_id, kind, created_at);
`,
  },
];
