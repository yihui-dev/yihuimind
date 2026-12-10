-- Versioned, transactional bootstrap. Existing state rows are deliberately preserved.
CREATE TABLE IF NOT EXISTS project_flags (
 project_id text NOT NULL, flag text NOT NULL CHECK(flag IN ('archived','deleted')),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(project_id,flag)
);
CREATE TABLE IF NOT EXISTS trash_items (
 id text PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('document','folder')),
 status text NOT NULL CHECK(status IN ('trashed','purged','archived')), title text NOT NULL,
 project_id text NOT NULL, project_title text NOT NULL, folder_path jsonb NOT NULL DEFAULT '[]',
 url text, document_id text, deleted_at timestamptz NOT NULL, purged_at timestamptz
);
ALTER TABLE trash_items DROP CONSTRAINT IF EXISTS trash_items_status_check;
ALTER TABLE trash_items ADD CONSTRAINT trash_items_status_check CHECK(status IN ('trashed','purged','archived'));
ALTER TABLE trash_items ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS trash_relocations (
 id bigserial PRIMARY KEY,kind text NOT NULL CHECK(kind IN ('document','folder')),key text NOT NULL,
 project_id text NOT NULL,original_folder_path jsonb NOT NULL DEFAULT '[]',restored_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
 id text PRIMARY KEY,title text NOT NULL,description text NOT NULL DEFAULT '',href text NOT NULL,
 metadata jsonb NOT NULL DEFAULT '{}',version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS documents (
 id text PRIMARY KEY,project_id text NOT NULL,title text NOT NULL,href text NOT NULL,
 source_path text NOT NULL,metadata jsonb NOT NULL DEFAULT '{}',body_hash text NOT NULL DEFAULT '',
 search_text text NOT NULL DEFAULT '',version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS documents_project_date ON documents(project_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS document_search_terms (
 term text NOT NULL,document_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE,PRIMARY KEY(term,document_id)
);
CREATE INDEX IF NOT EXISTS document_search_document ON document_search_terms(document_id);
CREATE TABLE IF NOT EXISTS marketing_posts (
 id text PRIMARY KEY,project_id text NOT NULL,title text NOT NULL,body text NOT NULL DEFAULT '',
 comment_content text NOT NULL DEFAULT '',language text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending_review','approved','scheduled','published','cancelled','failed')),
 asset_urls jsonb NOT NULL DEFAULT '[]',metadata jsonb NOT NULL DEFAULT '{}',
 markdown_path text,legacy_href text,version integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now(),created_at timestamptz NOT NULL DEFAULT now(),deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS marketing_posts_project ON marketing_posts(project_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS marketing_deliveries (
 id text PRIMARY KEY,post_id text NOT NULL REFERENCES marketing_posts(id),platform text NOT NULL,
 account text NOT NULL DEFAULT '',language text NOT NULL DEFAULT '',scheduled_at timestamptz,
 timezone text NOT NULL DEFAULT 'Asia/Shanghai',status text NOT NULL DEFAULT 'draft'
 CHECK(status IN ('draft','pending_review','approved','scheduled','published','cancelled','failed')),
 native_scheduled boolean NOT NULL DEFAULT false,platform_sync_status text NOT NULL DEFAULT 'not_required'
 CHECK(platform_sync_status IN ('not_required','pending','synced','failed')),
 link_mode text NOT NULL DEFAULT 'comment' CHECK(link_mode IN ('bio','comment','none')),
 comment_content text NOT NULL DEFAULT '',published_url text,metadata jsonb NOT NULL DEFAULT '{}',
 version integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_delivery_date ON marketing_deliveries(scheduled_at,post_id);
CREATE TABLE IF NOT EXISTS marketing_actions (
 id text PRIMARY KEY,project_id text NOT NULL,delivery_id text REFERENCES marketing_deliveries(id),
 action_date date NOT NULL,timezone text NOT NULL DEFAULT 'Asia/Shanghai',channel text NOT NULL,
 title text NOT NULL,published_url text NOT NULL,evidence jsonb NOT NULL,
 metadata jsonb NOT NULL DEFAULT '{}',version integer NOT NULL DEFAULT 1,recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ingestion_runs (
 id text PRIMARY KEY,project_id text NOT NULL,source text NOT NULL,status text NOT NULL,
 timezone text NOT NULL,archive_ref text,parameters jsonb NOT NULL DEFAULT '{}',
 started_at timestamptz NOT NULL DEFAULT now(),completed_at timestamptz,error text,version integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS metric_series (
 id text PRIMARY KEY,project_id text NOT NULL,source text NOT NULL,metric text NOT NULL,
 timezone text NOT NULL,unit text,metadata jsonb NOT NULL DEFAULT '{}',
 UNIQUE(project_id,source,metric,timezone)
);
CREATE TABLE IF NOT EXISTS metric_points (
 series_id text NOT NULL REFERENCES metric_series(id),date date NOT NULL,value double precision,
 missing_reason text,run_id text NOT NULL REFERENCES ingestion_runs(id),archive_ref text,
 version integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(series_id,date)
);
CREATE TABLE IF NOT EXISTS metric_bundles (
 project_id text NOT NULL,bundle_key text NOT NULL,payload jsonb NOT NULL,
 source text NOT NULL,timezone text NOT NULL,archive_ref text NOT NULL,body_hash text NOT NULL,
 version integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(project_id,bundle_key)
);
CREATE TABLE IF NOT EXISTS external_mappings (
 id bigserial PRIMARY KEY,provider text NOT NULL,entity_type text NOT NULL,entity_id text NOT NULL,
 external_id text NOT NULL,external_path text,baseline jsonb NOT NULL DEFAULT '{}',field_hashes jsonb NOT NULL DEFAULT '{}',
 synced_version integer NOT NULL DEFAULT 0,deleted_at timestamptz,updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(provider,entity_type,entity_id),UNIQUE(provider,entity_type,external_id)
);
CREATE TABLE IF NOT EXISTS sync_outbox (
 id uuid PRIMARY KEY,entity_type text NOT NULL,entity_id text NOT NULL,entity_version integer NOT NULL,
 provider text NOT NULL,payload jsonb NOT NULL,status text NOT NULL DEFAULT 'pending'
 CHECK(status IN ('pending','processing','succeeded','failed','conflict')),
 attempts integer NOT NULL DEFAULT 0,available_at timestamptz NOT NULL DEFAULT now(),
 locked_at timestamptz,last_error text,created_at timestamptz NOT NULL DEFAULT now(),completed_at timestamptz,
 UNIQUE(provider,entity_type,entity_id,entity_version)
);
CREATE INDEX IF NOT EXISTS sync_outbox_ready ON sync_outbox(status,available_at);
CREATE TABLE IF NOT EXISTS sync_conflicts (
 id uuid PRIMARY KEY,provider text NOT NULL,entity_type text NOT NULL,entity_id text NOT NULL,
 field text NOT NULL,baseline jsonb,local_value jsonb,external_value jsonb,
 status text NOT NULL DEFAULT 'open',resolution jsonb,created_at timestamptz NOT NULL DEFAULT now(),resolved_at timestamptz
);
CREATE TABLE IF NOT EXISTS change_events (
 id uuid PRIMARY KEY,operation_id uuid NOT NULL,actor_id text NOT NULL,action text NOT NULL,
 entity_type text NOT NULL,entity_id text NOT NULL,before_value jsonb,after_value jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS change_operation ON change_events(operation_id);
CREATE TABLE IF NOT EXISTS idempotency_keys (
 actor_id text NOT NULL,key text NOT NULL,request_hash text NOT NULL,response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(actor_id,key)
);
CREATE TABLE IF NOT EXISTS batch_operations (
 id uuid PRIMARY KEY,actor_id text NOT NULL,action text NOT NULL,before_value jsonb NOT NULL,
 after_value jsonb NOT NULL,undone_at timestamptz,created_at timestamptz NOT NULL DEFAULT now()
);
