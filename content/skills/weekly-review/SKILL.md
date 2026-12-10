---
name: weekly-review
description: Summarize completed tasks, timeline milestones, and next week's priorities from YihuiMind via MCP.
---

# Weekly Review Skill

Use this skill every Friday or Sunday to generate a concise weekly review grounded in real workspace state.

## Steps

1. Call `list_mainline_tasks` for the current Monday–Sunday range and split into **Shipped (`done`)** vs **Carry-over (`todo` / `in_progress`)**.
2. Call `list_timeline_entries` for the same date range to capture releases, documents, and milestones.
3. Draft a crisp review under `content/docs/daily-planning/YYYY-MM-DD-weekly-review.md` using bullet tables (no long walls of text).
4. Call `register_document` to index the review and update the sidebar.
5. Propose 3–5 focused tasks for next week and wait for user approval before calling `create_mainline_task`.
