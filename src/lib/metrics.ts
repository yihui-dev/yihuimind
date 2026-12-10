// Runtime dashboard data comes from the same PostgreSQL service used by collectors and MCP.
import { yihuimindConfig } from '@/lib/config';
import { serverActor } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';
import type { MarketingAction } from './marketing-actions';

export type GrowthUtmRow = {
  utmSource: string;
  utmCampaign: string;
  visitors7d: number;
  visitors30d: number;
  views30d: number;
};

export type GrowthPostVerdictRow = {
  key: string;
  date: string;
  platform: string;
  title: string;
  views: number | null;
  bookmarks: number | null;
  utmVisitors30d: number;
  verdict: string;
  nextAction: string;
  url: string;
};

export type GrowthOptActionRow = {
  actionId: string;
  priority: string;
  category: string;
  title: string;
  evidence: string;
  prescription: string;
  humanStatus: string;
  judgeOn: string;
};

export type GrowthLoopSlice = {
  todayBjt: string;
  detailDocHref: string;
  verdictCounts: {
    scale: number;
    iterate: number;
    observing: number;
    pause: number;
  };
  utms: GrowthUtmRow[];
  evaluatedPosts: GrowthPostVerdictRow[];
  optimizationActions: GrowthOptActionRow[];
};

export type DailyRow = { date: string } & Record<string, number | string | null>;

export type FunnelStep = {
  key: string;
  name: string;
  current: number | null;
  previous: number | null;
};
export type FunnelSeries = {
  funnel_id?: string;
  funnel_name?: string;
  note?: string;
  scope?: 'visitor' | 'session';
  window_days?: number | null;
  window_ms?: number;
  steps: FunnelStep[];
  status?: string;
};
export type FunnelFile = FunnelSeries & { source: string; alternatives?: FunnelSeries[] };

export type EventsHealthFile = {
  audited_at: string;
  target: string;
  schema?: string;
  events: [string, string, string][];
};

export type FeedbackItem = {
  date: string;
  kind: string;
  text: string;
  source?: string;
  url?: string | null;
};
export type FeedbackFile = {
  source: string;
  status?: string;
  note?: string;
  items: FeedbackItem[];
};

export type BreakdownItem = { name: string; value: number };

export type WebBundle = {
  key: string;
  domain: string;
  oaDaily: { note?: string; rows: DailyRow[] };
  oaBreakdowns: {
    window: { from: string; to: string } | null;
    note?: string;
    sessionLayering?: { finalized_through: string | null; provisional_through: string | null };
    totals: Record<string, number> | null;
    pages: { page_path: string; views: number; visitors: number; bounce_rate: number | null }[];
    sources: { referrer_domain: string; utm_source: string; views: number; visitors: number }[];
    devices: {
      device_type: string;
      browser: string;
      os: string;
      views: number;
      visitors: number;
    }[];
    countries: { country: string; visitors: number }[];
  };
  gscDaily: { note?: string; rows: DailyRow[] };
  gscTop: {
    window: { from: string; to: string };
    queries: {
      query: string;
      clicks: number;
      impressions: number;
      ctr: number;
      position: number;
    }[];
    pages: { page: string; clicks: number; impressions: number; ctr: number; position: number }[];
  };
  productDaily: { status?: string; note?: string; fields?: string[]; rows: DailyRow[] };
  feedback: FeedbackFile;
  eventsHealth: EventsHealthFile;
  funnel: FunnelFile;
  growthLoop?: GrowthLoopSlice;
};

export type SourceState = {
  coveredThrough: string | null;
  pulledAt: string | null;
  cadence: string;
  via: string;
  lagDays?: number;
  warning?: string;
};

export type DashboardData = {
  manifest: {
    updatedAt: string;
    timezone_note?: string;
    sources: Record<string, Record<string, SourceState> | SourceState>;
  };
  web: Record<string, WebBundle>;
  actions: Record<string, MarketingAction[]>;
};

export async function getDashboardData(actor?: {
  id: string;
  scopes: string[];
}): Promise<DashboardData> {
  const result = await service('query_dashboard', {}, actor ?? (await serverActor()));
  const bundles = result.bundles as Record<string, Record<string, unknown>>;
  const projects = yihuimindConfig.dashboard.projects;

  const web = Object.fromEntries(
    projects.map(({ key, domain }) => {
      const source = bundles[key] ?? {};
      const get = (name: string, fallback: unknown) =>
        source[name] ?? source[`${name}.json`] ?? fallback;
      return [
        key,
        {
          key,
          domain,
          oaDaily: get('oa-daily', { rows: [], note: '尚未采集' }),
          oaBreakdowns: get('oa-breakdowns', {
            window: null,
            totals: null,
            pages: [],
            sources: [],
            devices: [],
            countries: [],
          }),
          gscDaily: get('gsc-daily', { rows: [], note: '尚未采集' }),
          gscTop: get('gsc-top', { window: { from: '', to: '' }, queries: [], pages: [] }),
          productDaily: get('product-daily', { rows: [], status: 'pending', note: '尚未采集' }),
          feedback: get('feedback', { source: '未采集', items: [] }),
          eventsHealth: get('events-health', { audited_at: '', target: domain, events: [] }),
          funnel: get('funnel', { source: '未采集', steps: [] }),
          ...(source['growth-loop'] ? { growthLoop: source['growth-loop'] } : {}),
        },
      ];
    }),
  ) as DashboardData['web'];

  return {
    web,
    manifest: result.manifest ?? {
      updatedAt: result.runs?.[0]?.finishedAt ?? '',
      timezone_note: '各指标数据源保留原始时区口径，不做隐式跨时区拼接。',
      sources: {},
    },
    actions: Object.fromEntries(
      projects.map(({ key }) => [
        key,
        (result.actions?.[key] ?? []).filter(
          (item: MarketingAction) => item.status === 'published',
        ),
      ]),
    ) as DashboardData['actions'],
  };
}
