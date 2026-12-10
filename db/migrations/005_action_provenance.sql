-- Preserve historical actions even when publication links/evidence are unavailable.
ALTER TABLE marketing_actions ALTER COLUMN published_url DROP NOT NULL;
ALTER TABLE marketing_actions ALTER COLUMN recorded_at DROP NOT NULL;
ALTER TABLE marketing_actions ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published';
ALTER TABLE marketing_actions ADD COLUMN IF NOT EXISTS evidence_verified boolean NOT NULL DEFAULT false;
