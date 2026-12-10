ALTER TABLE sync_outbox ADD COLUMN IF NOT EXISTS lease_token uuid;
CREATE UNIQUE INDEX IF NOT EXISTS open_sync_conflict_field ON sync_conflicts(provider,entity_type,entity_id,field) WHERE status='open';
