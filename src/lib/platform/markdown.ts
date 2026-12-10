/** Pure canonical Markdown generation. Local handwritten notes require the original file. */
const labels: Record<string, string> = {
  draft: '选题 / 待撰写',
  pending_review: '待审核',
  approved: '已批准',
  scheduled: '已定时',
  published: '已发布',
  cancelled: '已取消',
  failed: '失败',
};
function iso(value: unknown) {
  if (value == null || value === '') return null;
  const s = String(value);
  const date = new Date(
    typeof value === 'number' ? value : s.includes('T') ? s : s.replace(' ', 'T') + '+08:00',
  );
  if (!Number.isFinite(date.getTime())) throw new Error('External schedule is invalid');
  return date.toISOString();
}
export function updateMarkdown(existing: string, post: Record<string, any>) {
  const deliveries = post.deliveries ?? [],
    schedules = deliveries.map((d: any) => iso(d.scheduledAt));
  const managed: Record<string, unknown> = {
    title: post.title,
    record_id: post.id,
    scheduled_at: new Set(schedules).size === 1 ? schedules[0] : null,
    status: labels[post.status] ?? post.status,
    language: post.language ?? '',
    local_asset_path: (post.assetUrls ?? []).join('\n'),
    deliveries: Object.fromEntries(
      deliveries.map((d: any) => [d.id, { scheduled_at: iso(d.scheduledAt), status: d.status }]),
    ),
    all_deliveries: null,
  };
  let text =
    existing || '---\n---\n\n## 一楼正文\n\n```text\n\n```\n\n## 二楼评论\n\n```text\n\n```\n';
  if (!/^---\r?\n/.test(text)) text = '---\n---\n' + text;
  const match = /^---\r?\n([\s\S]*?)\r?\n?---/.exec(text);
  if (!match) throw new Error('Markdown frontmatter is incomplete');
  let front = match[1];
  for (const [key, value] of Object.entries(managed)) {
    const line = `${key}: ${JSON.stringify(value)}`;
    const re = new RegExp(`^${key}:.*$`, 'm');
    front = re.test(front) ? front.replace(re, line) : front + `\n${line}`;
  }
  text = `---\n${front.trim()}\n---` + text.slice(match[0].length);
  for (const [heading, value] of [
    ['一楼正文', post.body ?? ''],
    ['二楼评论', post.commentContent ?? ''],
  ]) {
    const re = new RegExp(`(^## ${heading}\\s*\\n)([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm');
    if (re.test(text))
      text = text.replace(
        re,
        (_all, title, content) =>
          title +
          (/```(?:text)?\r?\n[\s\S]*?\r?\n```/.test(content)
            ? content.replace(
                /```(?:text)?\r?\n[\s\S]*?\r?\n```/,
                () => `\`\`\`text\n${value}\n\`\`\``,
              )
            : `\n\`\`\`text\n${value}\n\`\`\`\n\n` + content),
      );
    else text += `\n## ${heading}\n\n\`\`\`text\n${value}\n\`\`\`\n`;
  }
  return text;
}
