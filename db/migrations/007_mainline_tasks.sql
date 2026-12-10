-- Mainline daily/weekly board tasks backed by the single platform PostgreSQL database.
CREATE TABLE IF NOT EXISTS mainline_tasks (
  id text PRIMARY KEY,
  task_date date NOT NULL,
  title text NOT NULL,
  project_tag text NOT NULL DEFAULT '',
  scope text NOT NULL DEFAULT 'company' CHECK (scope IN ('company', 'personal')),
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
  sort_order integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS mainline_tasks_date_order
  ON mainline_tasks (task_date, sort_order, created_at)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS mainline_tasks_scope_date
  ON mainline_tasks (scope, task_date)
  WHERE deleted_at IS NULL;
