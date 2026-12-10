-- Keep a versioned restoration tombstone so an old client cannot recreate version 1 (ABA).
ALTER TABLE trash_items DROP CONSTRAINT IF EXISTS trash_items_status_check;
ALTER TABLE trash_items ADD CONSTRAINT trash_items_status_check CHECK(status IN ('trashed','purged','archived','restored'));
