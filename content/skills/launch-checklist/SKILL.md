---
name: launch-checklist
description: Coordinate a product release across YihuiMind tasks, timeline, docs, and optional marketing drafts with human approval gates.
---

# Launch Checklist Skill

Use this skill to orchestrate a clean release without ever auto-publishing external posts.

## Workflow

1. Verify release notes exist under `content/docs/{project}/` and are registered via `register_document`.
2. Create draft announcements via `create_marketing_post` with `status: "pending_review"` (never mark `published` without verified public URL evidence).
3. Record the release milestone on `/timeline` using `add_timeline_entry` with `category: "release"`.
4. Mark completed launch tasks as `done` via `update_mainline_task` with optimistic `expectedVersion`.
