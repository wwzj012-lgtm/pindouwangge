/**
 * E 区：活跃与留存（P2，真口径）——C 区之后、待办条之前。
 *
 * 口径铁律（PRD §3 / 架构-dau §2）：
 * - 真口径只出「今日 DAU + WAU + 粘性 + 留存曲线」；B 区曲线仍是代理序列，
 *   两种口径不混画（本次不替换 B 区的「互动活跃用户（代理）」标注）。
 * - activeSource 三态副注写死：telemetry → 「含遥测行为」、proxy → 「代理口径
 *   （遥测未覆盖）」、null → 「口径未知」。
 * - 空值三分法沿用 v1：wau=0 → 粘性 null → 「—」；观察中 cohort 不画数值，
 *   tooltip 显「观察中」；sinceDay 之前的数据无法回补，不造假曲线。
 * - sinceDay=null（0023 未执行）→ 整块空态；warning 由后端透出，前端不重复造。
 */

import React, { Suspense, useMemo } from 'react';
import { Activity, TrendingUp } from 'lucide-react';
import type { DashboardEngagement, RetentionChartRow } from '../adminDashboardModel';
import {
  deltaTone, engagementRetentionRows, engagementSourceLabel, formatCount, formatDeltaPercent,
  formatStickiness, retentionIsEmpty,
} from '../adminDashboardModel';
import { DashboardEmptyState } from './DashboardEmptyState';
import { useAdminChartColors } from './useAdminChartColors';

const LazyRetentionChart = React.lazy(() => import('./AdminDashboardCharts').then(module => ({ default: module.DashboardRetentionChart })));

/** E 区高度锚点：图表/空态固定 240px（移动 200px），卡片区行高固定，整体高度数据无关。 */
const RETENTION_CHART_HEIGHT = 240;

export function DashboardEngagement({ engagement }: { engagement: DashboardEngagement | null }) {
  const rows = useMemo(() => engagementRetentionRows(engagement?.retention ?? []), [engagement]);
  const colors = useAdminChartColors();

  // 三层空态（互斥）：
  // ① engagement 段缺失（旧 Worker）→ 整块空态；
  // ② sinceDay=null（0023 未执行）→ 整块空态（warning 后端已透出，不重复造）；
  // ③ 有 sinceDay 但留存曲线不可画（冷启动/全观察中）→ 只曲线区走空态，三卡照常显示。
  if (!engagement || engagement.sinceDay === null) {
    return <section className="admin-dash-panel admin-dash-engagement" aria-labelledby="admin-dash-engagement-title" data-dashboard-engagement>
      <div className="admin-dash-panel-head">
        <div>
          <h2 id="admin-dash-engagement-title"><i className="admin-dash-dot" data-tone="series-4" aria-hidden="true" />活跃与留存</h2>
          <p className="admin-dash-scope">真口径：遥测 ∪ 图纸 ∪ 发帖 ∪ 点赞 ∪ 收藏去重（UTC 当日）</p>
        </div>
      </div>
      <DashboardEmptyState icon={Activity} tone="primary" scope="engagement" className="admin-dash-empty-state--engagement"
        title={engagement ? '埋点身份尚未生效' : '服务端未返回活跃数据'}
        description={engagement
          ? '0023 迁移未执行：真活跃与留存自部署日起才有数据，此前无法回补'
          : 'Worker 可能是旧版本；真活跃与留存需新版接口与 0023 迁移'} />
    </section>;
  }

  const cold = retentionIsEmpty(rows);
  const observingLabels = rows.filter(row => row.observing).map(row => row.label);
  const source = engagement.activeSource;

  return <section className="admin-dash-panel admin-dash-engagement" aria-labelledby="admin-dash-engagement-title" data-dashboard-engagement
    data-engagement-source={source ?? 'none'}>
    <div className="admin-dash-panel-head">
      <div>
        <h2 id="admin-dash-engagement-title"><i className="admin-dash-dot" data-tone="series-4" aria-hidden="true" />活跃与留存</h2>
        <p className="admin-dash-scope" data-engagement-caliber>
          {engagementSourceLabel(source)} · UTC 当日切分
        </p>
      </div>
    </div>
    <div className="admin-dash-engagement-cards">
      <article className="admin-dash-kpi" data-engagement-card="dau">
        <span className="admin-dash-kpi-label">活跃用户（今日 DAU）</span>
        <strong className="admin-dash-kpi-value" data-engagement-value="dau">{formatCount(engagement.dau.today)}</strong>
        <p className="admin-dash-kpi-sub">
          <span>昨日同刻 {formatCount(engagement.dau.prevSameTime)}</span>
          <b className="admin-dash-delta" data-tone={deltaTone(engagement.dau.deltaPct)}
            data-engagement-delta="dau">{formatDeltaPercent(engagement.dau.deltaPct)}</b>
        </p>
      </article>
      <article className="admin-dash-kpi" data-engagement-card="wau">
        <span className="admin-dash-kpi-label">周活跃用户（WAU）</span>
        <strong className="admin-dash-kpi-value" data-engagement-value="wau">{formatCount(engagement.wau)}</strong>
        <p className="admin-dash-kpi-sub"><span>滚动 7 天（含当日）去重</span></p>
      </article>
      <article className="admin-dash-kpi" data-engagement-card="stickiness">
        <span className="admin-dash-kpi-label">粘性 DAU / WAU</span>
        <strong className="admin-dash-kpi-value" data-engagement-value="stickiness"
          data-tone={engagement.stickiness === null ? 'muted' : undefined}>
          {formatStickiness(engagement.stickiness)}
        </strong>
        <p className="admin-dash-kpi-sub"><span>wau=0 时显示「—」，不是 0%</span></p>
      </article>
    </div>
    {cold
      ? <DashboardEmptyState icon={TrendingUp} tone="primary" scope="engagement-retention" className="admin-dash-empty-state--engagement"
        title={`留存数据自 ${engagement.sinceDay} 起累计`}
        description="不足 7 天观察窗的注册日显示「观察中」，观察窗走完前不显示数值" />
      : <div className="admin-dash-chart admin-dash-chart--retention" data-dashboard-chart="retention">
        <Suspense fallback={<div className="admin-dash-chart-skeleton" style={{ height: RETENTION_CHART_HEIGHT }} role="status" aria-live="polite"><span className="admin-hidden-text">图表加载中</span></div>}>
          <LazyRetentionChart rows={rows} colors={colors} />
        </Suspense>
      </div>}
    {/* 观察中说明：固定占位槽（无观察日时空内容），有数据/冷启动同高（todo-note 同款手法）。 */}
    <p className="admin-dash-scope admin-dash-observing-slot" data-engagement-observing>
      {observingLabels.length > 0 ? `观察中：${observingLabels.join('、')}（注册未满 7 天，曲线在此断开，不显示数值）` : ''}
    </p>
    <p className="admin-dash-scope" data-engagement-since>真活跃自 {engagement.sinceDay} 起，此前无法回补</p>
  </section>;
}
