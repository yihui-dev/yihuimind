// Parse only entries in the Bookmarks timeline, never the recommendations or quoted tweets as separate bookmarks.
export function parseBookmarkPage(payload) {
  if (Array.isArray(payload?.errors) && payload.errors.length) throw new Error('X 返回接口错误，本次同步已停止');
  let instructions;
  function find(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 14 || instructions) return;
    if (Array.isArray(node.instructions)) { instructions = node.instructions; return; }
    for (const value of Object.values(node)) find(value, depth + 1);
  }
  find(payload?.data);
  if (!instructions) throw new Error('X 收藏接口格式变化，已停止以免漏存');
  if (!instructions.some(i => Array.isArray(i.entries) || i.entry || i.type === 'TimelineTerminateTimeline')) throw new Error('未识别到收藏列表，已停止');
  const entries = instructions.flatMap(i => i.entries || (i.entry ? [i.entry] : []));
  let cursor = null;
  let explicitEnd = instructions.some(i => i.type === 'TimelineTerminateTimeline' && i.direction === 'Bottom');
  const items = [];
  const unavailable = [];
  const recordUnavailable = (entry, reason) => {
    const id = entry.entryId?.match(/^tweet-(\d{1,25})$/)?.[1];
    if (!id) throw new Error('无法识别缺失收藏的 ID，已停止');
    unavailable.push({ id, reason });
  };
  for (const entry of entries) {
    const content = entry.content;
    if (content?.cursorType === 'Bottom') cursor = content.value || null;
    const result = content?.itemContent?.tweet_results?.result;
    if (!result) {
      if (entry.entryId?.startsWith('tweet-')) recordUnavailable(entry, 'X 收藏接口未返回帖子内容，原因未确认');
      continue;
    }
    const tweet = result.tweet || result;
    const legacy = tweet.legacy;
    const user = tweet.core?.user_results?.result;
    const handle = user?.core?.screen_name || user?.legacy?.screen_name;
    if (!legacy || !tweet.rest_id || !handle) {
      if (['TweetUnavailable', 'TweetTombstone'].includes(tweet.__typename)) {
        recordUnavailable(entry, 'X 将此帖子标记为不可访问'); continue;
      }
      throw new Error('收藏内容格式发生变化，已停止同步');
    }
    const note = tweet.note_tweet?.note_tweet_results?.result;
    const article = tweet.article?.article_results?.result;
    const quote = tweet.quoted_status_result?.result;
    const quoted = quote?.tweet || quote;
    const quotedNote = quoted?.note_tweet?.note_tweet_results?.result;
    let text = note?.text || legacy.full_text || '';
    if (article) text = [text, article.title, article.plain_text || article.preview_text].filter(Boolean).join('\n\n');
    for (const link of [...(legacy.entities?.urls || []), ...(note?.entity_set?.urls || [])]) {
      if (link.url && link.expanded_url) text = text.split(link.url).join(link.expanded_url);
    }
    const media = legacy.extended_entities?.media || legacy.entities?.media || [];
    items.push({
      id: tweet.rest_id, url: `https://x.com/${handle}/status/${tweet.rest_id}`,
      sourceOrder: entry.sortIndex || null,
      handle, author: user?.core?.name || user?.legacy?.name || handle, text,
      publishedAt: legacy.created_at || null,
      images: media.map(m => m.media_url_https).filter(Boolean),
      hasVideo: media.some(m => ['video', 'animated_gif'].includes(m.type)),
      quotedText: quotedNote?.text || quoted?.legacy?.full_text || '',
      truncated: Boolean((article && !article.plain_text) || (!note?.text && legacy.truncated)),
    });
  }
  // A recognized timeline response without a bottom cursor represents its end.
  // A cursor with no tweets is not treated as the end (could be unavailable entries).
  explicitEnd ||= cursor === null;
  const empty = !items.length && !unavailable.length;
  if (empty && entries.some(entry => !entry.content?.cursorType)) throw new Error('空页包含未知条目，已停止以免漏存');
  return { items, unavailable, cursor, end: explicitEnd, empty };
}
