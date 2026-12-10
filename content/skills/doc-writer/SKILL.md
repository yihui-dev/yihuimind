---
name: doc-writer
description: Write structured project documents under content/docs/{project}/ and register them cleanly in YihuiMind.
---

# Doc Writer Skill

Use this skill whenever creating a product spec, architecture doc, research note, or changelog inside YihuiMind.

## Rules

1. Always place files under `content/docs/{project}/` with clear YAML frontmatter (`title`, `description`).
2. Prefer tables, short numbered steps, and ECharts code blocks over dense paragraphs.
3. After writing the file, immediately run `pnpm doc:add <relative-path>` or call the `register_document` MCP tool so the search index, sidebar, and home strip stay in sync.
4. Append a milestone via `add_timeline_entry` when the document marks a major deliverable.
