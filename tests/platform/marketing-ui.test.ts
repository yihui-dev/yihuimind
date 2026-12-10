import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDay,
  buildPostPatch,
  filterMarketingPosts,
  localInput,
  parseMarketingFilters,
  serializeMarketingFilters,
  weekStart,
  type MarketingPost,
} from '../../src/components/marketing-board/marketing-model';
const post: MarketingPost = {
  id: 'stable-one',
  title: '中文测试',
  body: '正文',
  projectId: 'acme-studio',
  status: 'approved',
  version: 7,
  assetUrl: 'https://example.test/one.png',
  assetUrls: ['https://example.test/one.png', 'https://example.test/two.png'],
  deliveries: [
    {
      id: 'delivery-x',
      platform: 'X',
      scheduledAt: '2026-12-31T16:30:00Z',
      status: 'scheduled',
      version: 4,
      nativeScheduled: true,
      platformSyncStatus: 'pending',
      commentContent: '二楼',
    },
    {
      id: 'delivery-ig',
      platform: 'Instagram',
      scheduledAt: '2027-01-02T02:15:00Z',
      status: 'published',
      version: 6,
      linkMode: 'bio',
    },
  ],
};
test('week and datetime controls retain Shanghai calendar across year and leap boundaries', () => {
  assert.equal(weekStart('2027-01-01'), '2026-12-28');
  assert.equal(addDay('2026-12-28', 7), '2027-01-04');
  assert.equal(addDay('2028-02-28', 1), '2028-02-29');
  assert.equal(localInput(post.deliveries[0].scheduledAt), '2027-01-01T00:30');
});
test('marketing URLs restore every filter including pending platform schedules and unicode', () => {
  for (const syncFilter of ['errors', 'pending', 'platform']) {
    const filters = {
      week: '2026-12-28',
      view: 'list',
      project: 'acme-studio',
      status: 'scheduled',
      query: '中文 正文',
      syncFilter,
    };
    assert.deepEqual(parseMarketingFilters(serializeMarketingFilters(filters)), filters);
  }
  assert.equal(
    parseMarketingFilters(new URLSearchParams('week=2026-99-99'), new Date('2026-11-17T00:00:00Z'))
      .week,
    '2026-11-16',
  );
  assert.equal(
    filterMarketingPosts([post], {
      week: '2026-12-28',
      view: 'list',
      project: 'acme-studio',
      status: 'scheduled',
      query: '中文',
      syncFilter: 'platform',
    }).length,
    1,
  );
  assert.equal(
    filterMarketingPosts([post], {
      week: '2026-12-28',
      view: 'list',
      project: '',
      status: '',
      query: '',
      syncFilter: 'errors',
    }).length,
    0,
  );
});
test('editing approved body sends a versioned content patch without overwriting independent published delivery state', () => {
  const draft = structuredClone(post);
  draft.body = '新正文';
  const input = buildPostPatch(post, draft, structuredClone(post.deliveries), 'save-body');
  assert.deepEqual(input, {
    id: 'stable-one',
    expectedVersion: 7,
    idempotencyKey: 'save-body',
    body: '新正文',
  });
  assert.equal(post.deliveries[1].status, 'published');
});
test('only an edited delivery is patched, preserving independent version checks across weeks', () => {
  const deliveries = structuredClone(post.deliveries);
  deliveries[0].scheduledAt = '2027-01-07T16:30:00Z';
  const patch = buildPostPatch(post, structuredClone(post), deliveries, 'move-one');
  assert.deepEqual(patch.deliveries, [
    { id: 'delivery-x', expectedVersion: 4, scheduledAt: '2027-01-07T16:30:00Z' },
  ]);
  assert.equal('status' in patch, false);
  assert.equal('assetUrls' in patch, false);
});
