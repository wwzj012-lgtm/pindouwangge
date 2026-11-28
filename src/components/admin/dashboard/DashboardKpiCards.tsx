/**
 * A 区：4 张决策卡（PRD §3 首屏四问）。
 *
 * ① 今日新增创作者（含昨日同刻环比）② 发布转化率 ③ 待处理合计 ④ 24h 错误率。
 * 全部只读已解析的 analytics；无数据一律「—」，绝不补 0。
 *
 * 视觉精修批次 2（用户反馈 1/3）：每卡右上角一枚 36×36 图标 chip（8px 圆角 soft 底），
 * 图标色走语义 token；待处理 >0 时数值 warning + 徽标「需处理」，错误率 >0 时数值 danger。
 */

import React from 'react';
import { Inbox, ShieldAlert, TrendingUp, Users } from 'lucide-react';
import type { DashboardAnalytics, DashboardRange } from '../adminDashboardModel';
import {
  conversionIsIncomparable, conversionLabel, deltaTone, formatCount, formatDeltaPercent, formatRatePercent,
} from '../adminDashboardModel';

export function DashboardKpiCards({ analytics, range }: { analytics: DashboardAnalytics | null; range: DashboardRange }) {
  const kpis = analytics?.kpis;
  const conversionIncomparable = conversionIsIncomparable(kpis?.publishConversion.rate ?? null);
  const pendingTotal = kpis?.pendingTotal ?? 0;
  const pendingNote = kpis
    ? '审核 ' + formatCount(kpis.pendingBreakdown.reviews) + ' / 举报 ' + formatCount(kpis.pendingBreakdown.reports)
      + (kpis.pendingBreakdown.reportsReviewing > 0 ? '（复核 ' + formatCount(kpis.pendingBreakdown.reportsReviewing) + '）' : '')
    : '—';
  const errorNote = kpis
    ? '错误 ' + formatCount(kpis.errorRate24hProxy.errors) + ' / 请求 ' + formatCount(kpis.errorRate24hProxy.requests)
    : '—';
  const errorRate = kpis?.errorRate24hProxy.rate ?? null;

  return <section className="admin-dash-kpis" aria-label="核心指标" data-dashboard-kpis>
    <article className="admin-dash-kpi" data-kpi-card="creators">
      <div className="admin-dash-kpi-head">
        <span className="admin-dash-kpi-head-title"><span className="admin-dash-kpi-label">今日新增创作者</span></span>
        <span className="admin-dash-kpi-icon" data-tone="primary" data-kpi-icon="creators" aria-hidden="true"><Users /></span>
      </div>
      <strong className="admin-dash-kpi-value" data-kpi-value="creators">{formatCount(kpis?.todayNewCreators)}</strong>
      <p className="admin-dash-kpi-sub">
        <span>昨日同刻 {formatCount(kpis?.todayNewCreatorsPrevSameTime)}</span>
        <b className="admin-dash-delta" data-tone={deltaTone(kpis?.todayNewCreatorsDeltaPct)}
          data-kpi-delta="creators">{formatDeltaPercent(kpis?.todayNewCreatorsDeltaPct)}</b>
      </p>
    </article>

    <article className="admin-dash-kpi" data-kpi-card="conversion">
      <div className="admin-dash-kpi-head">
        <span className="admin-dash-kpi-head-title"><span className="admin-dash-kpi-label">{range} 天发布转化率</span></span>
        <span className="admin-dash-kpi-icon" data-tone="teal" data-kpi-icon="conversion" aria-hidden="true"><TrendingUp /></span>
      </div>
      <strong className="admin-dash-kpi-value" data-kpi-value="conversion"
        data-tone={conversionIncomparable ? 'muted' : undefined}>
        {/* analytics 整段缺失（旧 Worker）→「—」；有 analytics 但分母 0 →「本期无样本」。 */}
        {kpis ? conversionLabel(kpis.publishConversion.rate, kpis.publishConversion.denominator) : '—'}
      </strong>
      <p className="admin-dash-kpi-sub">
        <span>图纸 {formatCount(kpis?.publishConversion.denominator)} → 发布 {formatCount(kpis?.publishConversion.numerator)}</span>
      </p>
    </article>

    <article className="admin-dash-kpi" data-kpi-card="pending">
      <div className="admin-dash-kpi-head">
        <span className="admin-dash-kpi-head-title">
          <span className="admin-dash-kpi-label">待处理</span>
          {pendingTotal > 0 && <span className="admin-dash-kpi-badge" data-tone="warning" data-kpi-badge="pending">需处理</span>}
        </span>
        <span className="admin-dash-kpi-icon" data-tone="warning" data-kpi-icon="pending" aria-hidden="true"><Inbox /></span>
      </div>
      <strong className="admin-dash-kpi-value" data-kpi-value="pending"
        data-tone={pendingTotal > 0 ? 'warning' : undefined}>{formatCount(kpis?.pendingTotal)}</strong>
      <p className="admin-dash-kpi-sub"><span>{pendingNote}</span></p>
    </article>

    <article className="admin-dash-kpi" data-kpi-card="error-rate">
      <div className="admin-dash-kpi-head">
        <span className="admin-dash-kpi-head-title"><span className="admin-dash-kpi-label">24 小时错误率</span></span>
        <span className="admin-dash-kpi-icon" data-tone="danger" data-kpi-icon="error-rate" aria-hidden="true"><ShieldAlert /></span>
      </div>
      <strong className="admin-dash-kpi-value" data-kpi-value="error-rate"
        data-tone={errorRate !== null && errorRate > 0 ? 'danger' : undefined}>
        {formatRatePercent(errorRate)}
      </strong>
      <p className="admin-dash-kpi-sub"><span>{errorNote}</span><span className="admin-dash-kpi-scope">代理口径</span></p>
    </article>
  </section>;
}
