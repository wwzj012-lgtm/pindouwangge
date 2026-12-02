import React from 'react';

/**
 * 批次 UI 精修 ⑤：统一行内空态（ux-empty-states 轻量变体）。
 *
 * 一行 12px 灰字 + 可选建议动作（链接式按钮），替代大卡空态——适用于
 * 下钻页签、筛选后空列表等「局部空」场景；首屏无数据等「页面级空」仍用
 * AdminEmptyState。≥11px、全 token，暗色 token 预留自然生效。
 */
export function AdminInlineEmpty({ message, actionLabel, onAction, testId }: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** data 标记（测试/截图定位），如 admin-inline-empty。 */
  testId?: string;
}) {
  return <p className="admin-inline-empty" role="status" {...(testId ? { 'data-admin-inline-empty': testId } : {})}>
    <span>{message}</span>
    {actionLabel && onAction && <button type="button" className="admin-inline-empty-action"
      onClick={onAction}>{actionLabel}</button>}
  </p>;
}
