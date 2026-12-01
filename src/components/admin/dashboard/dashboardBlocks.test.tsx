import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DashboardAnalytics } from '../adminDashboardModel';
import { parseDashboardAnalytics } from '../adminDashboardModel';
import { DashboardKpiCards } from './DashboardKpiCards';
import { DashboardEngagement } from './DashboardEngagement';
import { DashboardFunnel } from './DashboardFunnel';
import { DashboardQuality } from './DashboardQuality';
import { DashboardTodoBar } from './DashboardTodoBar';
import { DashboardTrendSection } from './DashboardTrendSection';

/**
 * A/C/D 区块渲染断言（不引 recharts：图表走 Suspense 懒加载，服务端渲染只出骨架/空态）。
 * 覆盖 PRD 验收：无数据「—」、本期无样本、口径不可比、待举报只认 open、代理口径文案。
 * 视觉精修批次 2：KPI 图标 chip、统一空态组件、C 区等高样式、待办语义副行。
 */

const cssPath = fileURLToPath(new URL('../admin.css', import.meta.url));
const css = readFileSync(cssPath, 'utf8');

const emptySeriesPoint = { date: '2025-11-11', newUsers: 0, activeUsersProxy: 0, works: 0, posts: 0, completions: 0, errors: 0, avgDurationMs: null };

function analytics(overrides: Record<string, unknown> = {}): DashboardAnalytics {
  const raw = {
    range: 7,
    todayStartUtc: '2025-11-11T00:00:00.000Z',
    kpis: {
      todayNewCreators: 12,
      todayNewCreatorsPrevSameTime: 10,
      todayNewCreatorsDeltaPct: 20,
      publishConversion: { numerator: 140, denominator: 412, rate: 140 / 412 },
      pendingTotal: 5,
      pendingBreakdown: { reviews: 3, reports: 2, reportsReviewing: 1 },
      errorRate24hProxy: { errors: 8, requests: 640, rate: 8 / 648 },
    },
    series: [emptySeriesPoint],
    comparison: {
      from: '2025-11-05', to: '2025-11-11', previousFrom: '2025-10-29', previousTo: '2025-11-05',
      current: { newUsers: 55, activeUsersProxy: 180, works: 412, completions: 268, posts: 140, errors: 21, requests: 4200 },
      previous: { newUsers: 49, activeUsersProxy: 165, works: 366, completions: 240, posts: 145, errors: 15, requests: 3900 },
      deltaPct: { newUsers: 12.24, activeUsersProxy: 9.09, works: 12.57, completions: 11.67, posts: -3.45, errors: 40, requests: 7.69 },
    },
    funnel: {
      works: 412, completions: 268, posts: 140,
      stepRate: { toCompletion: 268 / 412, toPublish: 140 / 268 },
      overallRate: 140 / 412, completionsAreEvents: true,
    },
    quality: {
      errorRateProxy: 8 / 648, errors: 8, requests: 640, avgDurationMs: 142, maxDurationMs: 980, durationSamples: 640,
      errorCodesTop5: [{ code: 'HTTP_500', count: 5 }, { code: 'OTHER', count: 3 }], unresolvedErrors: 3,
    },
    engagement: {
      activeSource: 'telemetry',
      dau: { today: 41, prevSameTime: 33, deltaPct: 24.24 },
      wau: 128,
      stickiness: 0.3203,
      sinceDay: '2025-10-25',
      retention: [
        { cohortDate: '2025-11-02', cohortSize: 9, retainedIn7d: 4, rate: 0.4444, observing: false },
        { cohortDate: '2025-11-10', cohortSize: 5, retainedIn7d: null, rate: null, observing: true },
      ],
    },
    ...overrides,
  };
  const parsed = parseDashboardAnalytics(raw);
  if (!parsed) throw new Error('fixture must parse');
  return parsed;
}

const render = (element: React.ReactElement): string => renderToStaticMarkup(element);

describe('KPI cards (A 区)', () => {
  it('renders the four decision numbers with their sub-lines', () => {
    const html = render(React.createElement(DashboardKpiCards, { analytics: analytics(), range: 7 }));
    expect(html).toContain('今日新增创作者');
    expect(html).toContain('7 天发布转化率');
    expect(html).toContain('待处理');
    expect(html).toContain('24 小时错误率');
    expect(html).toContain('>12<');
    expect(html).toContain('昨日同刻 10');
    expect(html).toContain('▲ +20.0%');
    expect(html).toContain('34.0%');
    expect(html).toContain('图纸 412 → 发布 140');
    expect(html).toContain('审核 3 / 举报 2（复核 1）');
    expect(html).toContain('错误 8 / 请求 640');
    expect(html).toContain('1.2%');
    expect(html).toContain('代理口径');
  });
  it('renders an icon chip on every card with semantic tones (primary/teal/warning/danger)', () => {
    const html = render(React.createElement(DashboardKpiCards, { analytics: analytics(), range: 7 }));
    expect(html).toContain('data-kpi-icon="creators"');
    expect(html).toContain('data-kpi-icon="conversion"');
    expect(html).toContain('data-kpi-icon="pending"');
    expect(html).toContain('data-kpi-icon="error-rate"');
    // 四枚 lucide 图标（SVG）都渲染出来了，语义 tone 与卡对应。
    expect(html).toContain('data-tone="primary" data-kpi-icon="creators"');
    expect(html).toContain('data-tone="teal" data-kpi-icon="conversion"');
    expect(html).toContain('data-tone="warning" data-kpi-icon="pending"');
    expect(html).toContain('data-tone="danger" data-kpi-icon="error-rate"');
    expect((html.match(/data-kpi-icon="[a-z-]+" aria-hidden="true"><svg/g) ?? []).length).toBe(4);
  });
  it('marks pending >0 with a warning value tone and a 需处理 badge', () => {
    const html = render(React.createElement(DashboardKpiCards, { analytics: analytics(), range: 7 }));
    expect(html).toContain('data-kpi-value="pending" data-tone="warning"');
    expect(html).toContain('data-kpi-badge="pending"');
    expect(html).toContain('需处理');
  });
  it('marks a nonzero error rate with the danger value tone', () => {
    const html = render(React.createElement(DashboardKpiCards, { analytics: analytics(), range: 7 }));
    expect(html).toContain('data-kpi-value="error-rate" data-tone="danger"');
  });
  it('drops the badge and semantic tones when there is nothing to act on', () => {
    const quiet = analytics({
      kpis: {
        todayNewCreators: 0, todayNewCreatorsPrevSameTime: 0, todayNewCreatorsDeltaPct: null,
        publishConversion: { numerator: 0, denominator: 0, rate: null },
        pendingTotal: 0, pendingBreakdown: { reviews: 0, reports: 0, reportsReviewing: 0 },
        errorRate24hProxy: { errors: 0, requests: 0, rate: null },
      },
    });
    const html = render(React.createElement(DashboardKpiCards, { analytics: quiet, range: 7 }));
    expect(html).not.toContain('需处理');
    expect(html).not.toContain('data-kpi-value="pending" data-tone');
    expect(html).not.toContain('data-kpi-value="error-rate" data-tone');
  });
  it('renders em dashes (never zeros) when analytics is missing', () => {
    const html = render(React.createElement(DashboardKpiCards, { analytics: null, range: 30 }));
    expect(html).toContain('30 天发布转化率');
    expect(html).not.toContain('0.0%');
    // 四张卡的数值位置全部是「—」。
    expect((html.match(/data-kpi-value="[a-z-]+">—</g) ?? []).length).toBe(4);
  });
  it('marks an incomparable conversion without clamping it to 100%', () => {
    const incomparable = analytics({
      kpis: {
        todayNewCreators: 1, todayNewCreatorsPrevSameTime: 0, todayNewCreatorsDeltaPct: null,
        publishConversion: { numerator: 5, denominator: 2, rate: 2.5 },
        pendingTotal: 0, pendingBreakdown: { reviews: 0, reports: 0, reportsReviewing: 0 },
        errorRate24hProxy: { errors: 0, requests: 0, rate: null },
      },
    });
    const html = render(React.createElement(DashboardKpiCards, { analytics: incomparable, range: 7 }));
    expect(html).toContain('—（口径不可比）');
    expect(html).not.toContain('100.0%');
    // 昨日同刻 0 → 环比无基线，显示「—」而不是 +∞。
    expect(html).toContain('>—<');
  });
});

describe('funnel (C 区)', () => {
  it('labels the second step as an event count and shows per-step + overall conversion', () => {
    const html = render(React.createElement(DashboardFunnel, { funnel: analytics().funnel }));
    expect(html).toContain('完成事件（含修订）');
    expect(html).toContain('65.0%'); // 268/412
    expect(html).toContain('52.2%'); // 140/268
    expect(html).toContain('34.0%'); // 140/412
    expect(html).toContain('data-funnel-step-rate="completions"');
    expect(html).toContain('data-funnel-overall');
    // 口径说明块：压轴信息填充（C 区等高）。
    expect(html).toContain('data-funnel-caliber');
    expect(html).toContain('口径说明');
  });
  it('shows the unified empty state for an empty window instead of 本期无样本 lines', () => {
    const html = render(React.createElement(DashboardFunnel, {
      funnel: { works: 0, completions: 0, posts: 0, stepRate: { toCompletion: null, toPublish: null }, overallRate: null, completionsAreEvents: true },
    }));
    expect(html).toContain('data-empty-scope="funnel"');
    expect(html).toContain('本期没有图纸创建记录');
    expect(html).toContain('先有创建，才有转化漏斗');
    expect(html).toContain('admin-dash-empty-state--fill');
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('Infinity');
  });
  it('returns rates above 100% as 口径不可比 without clamping', () => {
    const html = render(React.createElement(DashboardFunnel, {
      funnel: { works: 1, completions: 3, posts: 2, stepRate: { toCompletion: 3, toPublish: 2 / 3 }, overallRate: 2, completionsAreEvents: true },
    }));
    expect(html).toContain('—（口径不可比）');
    expect(html).not.toContain('300.0%');
    expect(html).not.toContain('200.0%');
  });
  it('renders the unified empty state when the funnel block is absent', () => {
    const html = render(React.createElement(DashboardFunnel, { funnel: null }));
    expect(html).toContain('data-empty-scope="funnel"');
    expect(html).toContain('本期没有图纸创建记录');
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('Infinity');
  });
});

describe('quality (C 区)', () => {
  it('renders the four facts, sample line and error-code top5', () => {
    const html = render(React.createElement(DashboardQuality, { analytics: analytics(), range: 7 }));
    expect(html).toContain('代理口径：真实错误率 ≥ 展示值');
    expect(html).toContain('1.2%');
    expect(html).toContain('142 ms');
    expect(html).toContain('980 ms');
    expect(html).toContain('错误码 Top5');
    expect(html).toContain('HTTP_500');
    expect(html).toContain('耗时样本 640 次');
  });
  it('collapses an all-quiet window to a success empty state and no chart', () => {
    const quiet = analytics({
      series: [emptySeriesPoint],
      quality: { errorRateProxy: null, errors: 0, requests: 0, avgDurationMs: null, maxDurationMs: null, durationSamples: 0, errorCodesTop5: [], unresolvedErrors: 0 },
    });
    const html = render(React.createElement(DashboardQuality, { analytics: quiet, range: 30 }));
    // 空错误是好状态：success 色正向表达。
    expect(html).toContain('data-empty-scope="quality"');
    expect(html).toContain('data-tone="success"');
    expect(html).toContain('近 30 天没有错误记录');
    expect(html).toContain('系统运行正常');
    expect(html).toContain('近 30 天无错误码记录');
    expect(html).not.toContain('NaN');
  });
});

describe('todo bar (D 区)', () => {
  it('keeps reports (open) separate from reviewing and shows the stock threshold', () => {
    const html = render(React.createElement(DashboardTodoBar, {
      todo: { pendingReviews: 3, pendingReports: 2, lowStockCodes: true, availableCodes: 42, lowStockThreshold: 50 },
      analytics: analytics(),
      onDrill: () => undefined,
    }));
    expect(html).toContain('待审核帖子');
    expect(html).toContain('待处理举报');
    expect(html).toContain('兑换码可用库存');
    expect(html).toContain('data-todo-value="reviews">3<');
    expect(html).toContain('data-todo-value="reports">2<');
    expect(html).toContain('复核中 1 条（不计入）');
    // 低库存 → danger 数值 + danger 副行「低于阈值 50」。
    expect(html).toContain('低于阈值 50');
    expect(html).toMatch(/data-todo-value="codes">42<\/strong>/);
    expect(html).toContain('data-tone="danger"');
    expect(html).not.toContain('data-tone="success"');
  });
  it('shows success 充足 sub-lines when everything is clear', () => {
    const html = render(React.createElement(DashboardTodoBar, {
      todo: { pendingReviews: 0, pendingReports: 0, lowStockCodes: false, availableCodes: 120, lowStockThreshold: 50 },
      analytics: null,
      onDrill: () => undefined,
    }));
    expect((html.match(/data-tone="success">充足</g) ?? []).length).toBe(3);
    expect(html).not.toContain('低于阈值');
  });
  it('renders em dashes when todo is absent instead of zeros', () => {
    const html = render(React.createElement(DashboardTodoBar, { todo: null, analytics: null, onDrill: () => undefined }));
    expect((html.match(/data-todo-value="[a-z]+">—</g) ?? []).length).toBe(3);
  });
});

describe('trend section (B 区)', () => {
  it('collapses an all-zero window to the unified empty state and never mounts the chart', () => {
    const html = render(React.createElement(DashboardTrendSection, { analytics: analytics(), range: 7, loading: false }));
    expect(html).toContain('data-empty-scope="trend"');
    expect(html).toContain('data-tone="primary"');
    expect(html).toContain('近 7 天还没有数据');
    expect(html).toContain('用户产生注册、创建或发布后，这里会出现趋势图');
    expect(html).toContain('UTC 0 点切分');
    expect(html).not.toContain('data-dashboard-chart="trend"');
  });
  it('renders the chart slot once there is data', () => {
    const withData = analytics({
      series: [{ date: '2025-11-11', newUsers: 5, activeUsersProxy: 4, works: 3, posts: 2, completions: 2, errors: 1, avgDurationMs: 142 }],
    });
    const html = render(React.createElement(DashboardTrendSection, { analytics: withData, range: 7, loading: false }));
    expect(html).toContain('data-dashboard-chart="trend"');
    expect(html).toContain('data-dashboard-chart-skeleton');
    expect(html).not.toContain('近 7 天还没有数据');
  });
});

describe('visual polish batch 2 (shared empty state + equal-height C grid)', () => {
  it('renders an icon inside every empty state', () => {
    const html = render(React.createElement(DashboardTrendSection, { analytics: analytics(), range: 7, loading: false }));
    // 空态圆底里有一枚 lucide 图标（20px SVG）。
    expect(html).toMatch(/admin-dash-empty-state-icon" aria-hidden="true"><svg/);
  });
  it('keeps the C grid equal-height plumbing in admin.css (stretch + flex fill + data-independent min-height)', () => {
    const grid = css.match(/\.admin-root \.admin-dash-grid \{[^}]*\}/)?.[0] ?? '';
    expect(grid).toContain('align-items:stretch');
    const panel = css.match(/\.admin-root \.admin-dash-grid > \.admin-dash-panel \{[^}]*\}/)?.[0] ?? '';
    expect(panel).toContain('display:flex');
    expect(panel).toContain('flex-direction:column');
    // 高度数据无关：C 区固定 min-height（桌面 528 ≥ 数据自然高 524；堆叠 560 ≥ 质量卡 559）。
    expect(panel).toContain('min-height:528px');
    expect(css).toMatch(/@media \(max-width:1023px\) \{[^@]*\.admin-root \.admin-dash-grid > \.admin-dash-panel \{ min-height:560px; \}/);
    const funnel = css.match(/\.admin-root \.admin-dash-grid \.admin-dash-funnel \{[^}]*\}/)?.[0] ?? '';
    expect(funnel).toContain('align-content:space-between');
    expect(css).toContain('.admin-root .admin-dash-grid .admin-dash-empty-state--fill { flex:1; }');
  });
  it('pins the trend empty state to the chart height (220 desktop / 180 mobile) so section height is data-independent', () => {
    const rule = css.match(/\.admin-root \.admin-dash-empty-state--trend \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('min-height:220px');
    const mobile = css.match(/@media \(max-width:639px\) \{[\s\S]*?\.admin-root \.admin-dash-empty-state--trend \{ min-height:180px; \}/)?.[0] ?? '';
    expect(mobile).toContain('min-height:180px');
  });
  it('always renders the todo note slot with a reserved line height (item height data-independent)', () => {
    const note = css.match(/\.admin-root \.admin-dash-todo-note \{[^}]*\}/)?.[0] ?? '';
    expect(note).toContain('min-height:18px');
    const todoSrc = readFileSync(fileURLToPath(new URL('./DashboardTodoBar.tsx', import.meta.url)), 'utf8');
    expect(todoSrc).toContain('data-tone={item.noteTone}>{item.note}</small>');
    expect(todoSrc).not.toContain('item.note && <small');
  });
  it('keeps section color dots on token series colors only', () => {
    // series-1 是圆点默认色（基础规则），2–4 各有 tone 覆盖，全部走序列 token。
    const dot = css.match(/\.admin-root \.admin-dash-dot \{[^}]*\}/)?.[0] ?? '';
    expect(dot).toContain('background:var(--admin-series-1)');
    for (const tone of ['series-2', 'series-3', 'series-4']) {
      expect(css).toMatch(new RegExp(`\\.admin-root \\.admin-dash-dot\\[data-tone='${tone}'\\] \\{ background:var\\(--admin-${tone}\\);? \\}`));
    }
    expect(dot).toContain('width:8px');
    expect(dot).toContain('height:8px');
    expect(dot).toContain('border-radius:999px');
  });
  it('styles the KPI icon chip from tokens (36×36, 8px radius, soft backgrounds)', () => {
    const chip = css.match(/\.admin-root \.admin-dash-kpi-icon \{[^}]*\}/)?.[0] ?? '';
    expect(chip).toContain('width:36px');
    expect(chip).toContain('height:36px');
    expect(chip).toContain('border-radius:var(--admin-radius)');
    expect(chip).toContain('background:var(--admin-primary-soft)');
    expect(css).toMatch(/\.admin-root \.admin-dash-kpi-icon\[data-tone='teal'\] \{ background:var\(--admin-teal-soft\)/);
    expect(css).toContain('--admin-teal-soft:#f0fdfa');
    const svg = css.match(/\.admin-root \.admin-dash-kpi-icon svg \{[^}]*\}/)?.[0] ?? '';
    expect(svg).toContain('width:24px');
  });
});

describe('engagement (E 区, P2)', () => {
  const engagementOf = (analyticsParsed: DashboardAnalytics | null) => analyticsParsed?.engagement ?? null;

  it('renders the three cards with values, prev-same-time delta and stickiness percent', () => {
    const parsed = analytics();
    const html = render(React.createElement(DashboardEngagement, { engagement: engagementOf(parsed) }));
    expect(html).toContain('data-dashboard-engagement');
    expect(html).toContain('活跃用户（今日 DAU）');
    expect(html).toContain('data-engagement-value="dau">41<');
    expect(html).toContain('昨日同刻 33');
    expect(html).toContain('▲ +24.2%');
    expect(html).toContain('data-engagement-value="wau">128<');
    expect(html).toContain('滚动 7 天（含当日）去重');
    expect(html).toContain('data-engagement-value="stickiness">32.0%<');
    // 口径副注（三态写死）+ sinceDay 副注。
    expect(html).toContain('data-engagement-caliber');
    expect(html).toContain('含遥测行为');
    expect(html).toContain('data-engagement-since');
    expect(html).toContain('真活跃自 2025-10-25 起，此前无法回补');
    expect(html).toContain('data-engagement-source="telemetry"');
    // 有可画留存点 → 图表槽位挂载（SSR 出骨架，recharts 在懒加载 chunk）。
    expect(html).toContain('data-dashboard-chart="retention"');
    // 观察中的 cohort 不进数值，给一行灰字说明。
    expect(html).toContain('data-engagement-observing');
    expect(html).toContain('观察中：11-10');
    expect(html).not.toContain('44.44%'); // 数值只在 tooltip/曲线里，卡面不重复
    expect(html).not.toContain('NaN');
  });

  it('switches the caliber note across the three activeSource tones', () => {
    for (const [source, label] of [['telemetry', '含遥测行为'], ['proxy', '代理口径（遥测未覆盖）'], [null, '口径未知']] as const) {
      const parsed = analytics({ engagement: { activeSource: source, dau: { today: 1, prevSameTime: 1, deltaPct: null }, wau: 2, stickiness: 0.5, sinceDay: '2025-10-25', retention: [] } });
      const html = render(React.createElement(DashboardEngagement, { engagement: engagementOf(parsed) }));
      expect(html).toContain(label);
      expect(html).toContain(`data-engagement-source="${source ?? 'none'}"`);
    }
  });

  it('collapses to the retention cold-start empty state when every cohort is still observing', () => {
    const parsed = analytics({
      engagement: {
        activeSource: 'telemetry',
        dau: { today: 3, prevSameTime: 0, deltaPct: null }, wau: 3, stickiness: 1, sinceDay: '2025-11-04',
        retention: [{ cohortDate: '2025-11-10', cohortSize: 5, retainedIn7d: null, rate: null, observing: true }],
      },
    });
    const html = render(React.createElement(DashboardEngagement, { engagement: engagementOf(parsed) }));
    expect(html).toContain('data-empty-scope="engagement-retention"');
    expect(html).toContain('留存数据自 2025-11-04 起累计');
    expect(html).toContain('不足 7 天观察窗的注册日显示「观察中」');
    expect(html).not.toContain('data-dashboard-chart="retention"');
    // 三卡照常显示，绝不因冷启动丢卡。
    expect(html).toContain('data-engagement-value="dau">3<');
  });

  it('shows the section empty state when the engagement block is missing (old worker)', () => {
    const html = render(React.createElement(DashboardEngagement, { engagement: null }));
    expect(html).toContain('data-empty-scope="engagement"');
    expect(html).toContain('服务端未返回活跃数据');
    expect(html).toContain('Worker 可能是旧版本');
    expect(html).not.toContain('data-engagement-value');
    expect(html).not.toContain('NaN');
  });

  it('shows the 0023 empty state when sinceDay is null (migration not applied)', () => {
    const parsed = analytics({
      engagement: { activeSource: null, dau: { today: 0, prevSameTime: 0, deltaPct: null }, wau: 0, stickiness: null, sinceDay: null, retention: [] },
    });
    const html = render(React.createElement(DashboardEngagement, { engagement: engagementOf(parsed) }));
    expect(html).toContain('data-empty-scope="engagement"');
    expect(html).toContain('埋点身份尚未生效');
    expect(html).toContain('0023 迁移未执行');
    // 后端 warnings 已透出，前端不重复造一行 warning。
    expect(html).not.toContain('data-dashboard-warning');
  });

  it('keeps E 区 height data-independent plumbing in admin.css (anchored panel + fixed chart/empty heights)', () => {
    const panel = css.match(/\.admin-root \.admin-dash-engagement \{[^}]*\}/)?.[0] ?? '';
    expect(panel).toContain('min-height:452px');
    expect(panel).toContain('flex-direction:column');
    const chart = css.match(/\.admin-root \.admin-dash-chart--retention \{[^}]*\}/)?.[0] ?? '';
    expect(chart).toContain('height:240px');
    const empty = css.match(/\.admin-root \.admin-dash-empty-state--engagement \{[^}]*\}/)?.[0] ?? '';
    expect(empty).toContain('min-height:240px');
    const mobile = css.match(/@media \(max-width:639px\) \{[\s\S]*?\n\}/)?.[0] ?? '';
    expect(mobile).toContain('.admin-root .admin-dash-engagement { min-height:640px; }');
    expect(mobile).toContain('.admin-root .admin-dash-engagement-cards { grid-template-columns:minmax(0,1fr); }');
    expect(mobile).toContain('.admin-root .admin-dash-chart--retention { height:200px; }');
    expect(mobile).toContain('.admin-root .admin-dash-empty-state--engagement { min-height:200px; }');
  });

  it('renders the section color dot from the series-4 token', () => {
    const html = render(React.createElement(DashboardEngagement, { engagement: engagementOf(analytics()) }));
    expect(html).toContain(`<i class="admin-dash-dot" data-tone="series-4" aria-hidden="true"></i>活跃与留存`);
  });
});
