/**
 * D 区：待办条（待审核 / 待举报 / 兑换码库存），三项可点击下钻。
 *
 * 计数口径必须与目标列表默认筛选一致（PRD P0-5）：
 * - 待审核：`community_post_moderation.state = 'pending'` → community 页 preset=review-queue
 * - 待举报：`content_reports.status = 'open'` → community 页 preset=reports
 *   `reportsReviewing` 只作副行灰字，不并入待举报数（与举报列表默认筛选对齐）
 * - 兑换码：可用库存（`used=0 AND delete_pending_at IS NULL`）→ codes 页 preset=low-stock
 *
 * 视觉精修批次 2（用户反馈 3）：=0 / 库存充足 → success 副行「充足」（正向表达）；
 * 库存低于阈值 → danger 数值 + danger 副行「低于阈值 N」。
 */

import React from 'react';
import type { DashboardAnalytics, DashboardTodo } from '../adminDashboardModel';
import { formatCount, todoDrillQuery } from '../adminDashboardModel';

// 批次 B：扩 runLogs（错误事件闭环深链 ?section=runLogs&er_st=open）。
export type DashboardTarget = 'community' | 'codes' | 'runLogs';

interface TodoItem {
  key: string;
  label: string;
  value: string;
  tone: 'danger' | 'warning' | 'neutral';
  note?: string;
  noteTone?: 'success' | 'danger';
  target: DashboardTarget;
  query: Record<string, string>;
}

export function DashboardTodoBar({ todo, analytics, onDrill }: {
  todo: DashboardTodo | null;
  analytics: DashboardAnalytics | null;
  onDrill: (target: DashboardTarget, query?: Record<string, string>) => void;
}) {
  const reviewing = analytics?.kpis.pendingBreakdown.reportsReviewing ?? 0;
  const reviews = todo?.pendingReviews ?? 0;
  const reports = todo?.pendingReports ?? 0;
  const lowStock = Boolean(todo?.lowStockCodes);
  const threshold = typeof todo?.lowStockThreshold === 'number' ? todo.lowStockThreshold : null;
  const items: TodoItem[] = [
    {
      key: 'reviews',
      label: '待审核帖子',
      value: formatCount(todo?.pendingReviews),
      tone: reviews > 0 ? 'warning' : 'neutral',
      note: reviews > 0 ? undefined : '充足',
      noteTone: reviews > 0 ? undefined : 'success',
      target: 'community',
      query: todoDrillQuery('reviews'),
    },
    {
      key: 'reports',
      label: '待处理举报',
      value: formatCount(todo?.pendingReports),
      tone: reports > 0 ? 'danger' : 'neutral',
      note: reports > 0
        ? (reviewing > 0 ? '复核中 ' + formatCount(reviewing) + ' 条（不计入）' : undefined)
        : '充足',
      noteTone: reports > 0 ? undefined : 'success',
      target: 'community',
      query: todoDrillQuery('reports'),
    },
    {
      key: 'codes',
      label: '兑换码可用库存',
      value: formatCount(todo?.availableCodes),
      tone: lowStock ? 'danger' : 'neutral',
      note: lowStock
        ? (threshold !== null ? '低于阈值 ' + formatCount(threshold) : '低于阈值')
        : '充足',
      noteTone: lowStock ? 'danger' : 'success',
      target: 'codes',
      query: todoDrillQuery('codes'),
    },
  ];

  return <section className="admin-dash-panel admin-dash-panel--todo" aria-labelledby="admin-dash-todo-title" data-dashboard-todo>
    <div className="admin-dash-panel-head">
      <h2 id="admin-dash-todo-title"><i className="admin-dash-dot" data-tone="series-4" aria-hidden="true" />待办</h2>
      <p className="admin-dash-scope">点击进入对应列表并带筛选条件</p>
    </div>
    <div className="admin-dash-todo">
      {items.map(item => <button type="button" key={item.key} className="admin-dash-todo-item" data-todo-card={item.key}
        data-tone={item.tone} aria-label={item.label + ' ' + item.value + '，去处理'}
        onClick={() => onDrill(item.target, item.query)}>
        <span className="admin-dash-todo-label">{item.label}</span>
        <strong data-todo-value={item.key}>{item.value}</strong>
        {/* 副行占位永远渲染（空内容也保留行高）：条目高度数据无关，零数据与有数据不跳动。 */}
        <small className="admin-dash-todo-note" data-tone={item.noteTone}>{item.note}</small>
        <span className="admin-dash-todo-action" aria-hidden="true">去处理 →</span>
      </button>)}
    </div>
  </section>;
}
