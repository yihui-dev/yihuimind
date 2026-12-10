-- Dedicated application database: runtime DML roles must not inherit PostgreSQL 14's PUBLIC CREATE grant.
-- PostgreSQL 15+ already defaults to this boundary. Explicitly preserve it on restored/older databases.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
