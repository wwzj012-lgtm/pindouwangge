/**
 * 仪表盘统一空态（视觉精修批次 2）：
 *
 * - 居中 soft 色圆底图标 + 主文案（13px/600）+ 副文案（11px muted）；
 * - 颜色只走 token（soft 底 / 语义色图标），禁止硬编码色值（PRD §5）；
 * - 语义：质量空态用 success（空错误是好状态，正向表达），趋势 primary、漏斗 teal；
 * - `fill` 修饰类：在 C 区两列网格里 flex:1 撑满相邻卡等高，消灭下方留白；
 * - **禁止伪造数据**：这里只有文字与一个静态图标，不画假曲线假柱。
 */

import React from 'react';
import type { LucideIcon } from 'lucide-react';

export type DashboardEmptyTone = 'primary' | 'teal' | 'success';

export function DashboardEmptyState({ icon: Icon, tone, title, description, scope, minHeight, fill = false, className }: {
  /** lucide 图标组件（20px，装在 44px 圆 soft 底里）。 */
  icon: LucideIcon;
  tone: DashboardEmptyTone;
  /** 主文案（一句话说明缺什么）。 */
  title: string;
  /** 副文案（解释数据从哪来 / 现在意味着什么）。 */
  description: string;
  /** 区块标识（测试锚点：data-empty-scope）。 */
  scope: string;
  /** 最小高度（内联兜底）；优先用 className 走 CSS（如趋势空态与图表同高的媒体查询）。 */
  minHeight?: number;
  /** 在 flex 列面板中撑满剩余高度（C 区等高用）。 */
  fill?: boolean;
  /** 附加修饰类（如 admin-dash-empty-state--trend）。 */
  className?: string;
}) {
  const classes = ['admin-dash-empty-state', fill ? 'admin-dash-empty-state--fill' : '', className ?? '']
    .filter(Boolean).join(' ');
  return <div className={classes}
    data-tone={tone} data-empty-scope={scope}
    style={!fill && minHeight !== undefined ? { minHeight } : undefined} role="status">
    <span className="admin-dash-empty-state-icon" aria-hidden="true"><Icon /></span>
    <p className="admin-dash-empty-state-title">{title}</p>
    <p className="admin-dash-empty-state-desc">{description}</p>
  </div>;
}
