import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { AdminApiResult, AdminRequest } from '../../src/components/admin/adminRequest';
import { AdminWelfare } from '../../src/components/admin/AdminWelfare';
import { RunLogsViewer } from '../../src/components/admin/RunLogsViewer';
import { AdminCommunityTagDictionary } from '../../src/components/admin/AdminCommunityTagDictionary';
import { SettingsDiffView } from '../../src/components/admin/SettingsDiffView';
import '../../src/components/admin/admin.css';

/**
 * 批次 A 截图 fixture（证据工具，非测试）：按 ?screen= 挂载对应模块，
 * 全部数据来自内存 mock，无任何真实网络请求。
 */

const ok = (data: unknown): AdminApiResult<unknown> => ({ ok: true, status: 200, data });

const activityItems = [
  { id: 'a1', actorUid: 'u_8f2c91d0', eventType: 'credits.checked_in', entityType: 'credit_checkin', entityId: null, metadata: { success: true }, occurredAt: Date.UTC(2026, 0, 12, 3, 21) },
  { id: 'a2', actorUid: 'u_5b77aa21', eventType: 'credits.checked_in', entityType: 'credit_checkin', entityId: null, metadata: { success: true }, occurredAt: Date.UTC(2026, 0, 12, 2, 4) },
  { id: 'a3', actorUid: 'u_9c01dd44', eventType: 'credits.checked_in', entityType: 'credit_checkin', entityId: null, metadata: { success: true }, occurredAt: Date.UTC(2026, 0, 12, 1, 47) },
  { id: 'a4', actorUid: 'u_1e55bb03', eventType: 'community_post.published', entityType: 'community_post', entityId: 'post_9f2a', metadata: {}, occurredAt: Date.UTC(2026, 0, 11, 22, 10) },
  { id: 'a5', actorUid: null, eventType: 'pattern.renamed', entityType: 'pattern', entityId: 'w_3381', metadata: {}, occurredAt: Date.UTC(2026, 0, 11, 20, 2) },
];

const tagItems = [
  { tag: '花', name: '花朵', usageCount: 128, status: 'active', createdAt: '2025-06-01T00:00:00Z' },
  { tag: '花火', name: '花火大会', usageCount: 64, status: 'active', createdAt: '2025-06-02T00:00:00Z' },
  { tag: '花篮', name: '花篮', usageCount: 12, status: 'active', createdAt: '2025-06-03T00:00:00Z' },
];

const historyItems = [
  { id: 'hist_9b31', actorUid: 'op_4f21c7', action: 'settings.upsert', targetType: 'system_setting', key: 'checkin_reward_cycle_units', before: [400, 400, 400, 500, 600, 800, 1000], after: [400, 500, 500, 600, 600, 800, 1200], note: '上调第 2-4 天与周期末奖励', createdAt: Date.UTC(2026, 0, 10, 9, 30) },
  { id: 'hist_7a02', actorUid: 'op_4f21c7', action: 'settings.upsert', targetType: 'system_setting', key: 'checkin_reward_cycle_units', before: null, after: [400, 400, 400, 500, 600, 800, 1000], note: '首次配置七日签到周期', createdAt: Date.UTC(2025, 11, 2, 15, 0) },
];

const mockRequest: AdminRequest = async <T,>(path: string, init?: RequestInit): Promise<AdminApiResult<T>> => {
  const url = new URL('https://worker.test' + path);
  const p = url.pathname;
  if (p === '/api/admin/welfare/rules') return ok({ rules: [
    { id: 'rule_signup_20', name: '新注册送 20 积分', triggerType: 'signup', amountUnits: 200, enabled: true, note: '拉新基础福利', createdBy: 'op_4f21c7', createdAt: Date.UTC(2025, 11, 1), updatedAt: Date.UTC(2026, 0, 2), grantedUsers: 4127, grantedUnits: 825400 },
    { id: 'rule_manual_cny', name: '春节活动全员 50 积分', triggerType: 'manual', amountUnits: 500, enabled: true, note: '限时活动', createdBy: 'op_4f21c7', createdAt: Date.UTC(2026, 0, 5), updatedAt: Date.UTC(2026, 0, 5), grantedUsers: 3890, grantedUnits: 1945000 },
    { id: 'rule_signup_legacy', name: '早期注册 10 积分', triggerType: 'signup', amountUnits: 100, enabled: false, note: null, createdBy: null, createdAt: Date.UTC(2025, 7, 14), updatedAt: Date.UTC(2025, 9, 1), grantedUsers: 2314, grantedUnits: 231400 },
  ] }) as unknown as AdminApiResult<T>;
  if (p === '/api/admin/settings/checkin') return ok({ cycleUnits: [400, 500, 500, 600, 600, 800, 1200] }) as unknown as AdminApiResult<T>;
  if (p === '/api/admin/run-logs') {
    const eventType = url.searchParams.get('eventType');
    const actor = url.searchParams.get('actor');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    const items = activityItems.filter(item =>
      (!eventType || item.eventType === eventType)
      && (!actor || item.actorUid === actor)
      && (!from || item.occurredAt >= Date.parse(from + 'T00:00:00Z'))
      && (!to || item.occurredAt < Date.parse(to + 'T00:00:00Z') + 86_400_000));
    return ok({ type: 'activity', items, total: items.length, limit: 30, offset: 0 }) as unknown as AdminApiResult<T>;
  }
  if (p === '/api/admin/community/tags/dictionary') {
    const q = url.searchParams.get('q') ?? '';
    const items = q ? tagItems.filter(item => item.tag.startsWith(q) || item.name.startsWith(q)) : tagItems;
    return ok({ items, total: items.length, limit: 500, offset: 0 }) as unknown as AdminApiResult<T>;
  }
  if (p === '/api/admin/system-settings/history') return ok({ items: historyItems, total: 2, limit: 50, offset: 0 }) as unknown as AdminApiResult<T>;
  if (p === '/api/admin/system-settings') return ok({ items: [{ key: 'checkin_reward_cycle_units', value: [400, 500, 500, 600, 600, 800, 1200], description: '七日签到周期奖励（单位制）' }], total: 1, limit: 100, offset: 0 }) as unknown as AdminApiResult<T>;
  if (p === '/api/admin/system-settings/rollback') return ok({ rolledBack: true, key: 'checkin_reward_cycle_units', historyId: 'hist_9b31' }) as unknown as AdminApiResult<T>;
  return ok({ items: [], total: 0 }) as unknown as AdminApiResult<T>;
};

function Screen() {
  const screen = new URLSearchParams(window.location.search).get('screen') ?? 'welfare';
  useEffect(() => {
    if (screen !== 'rollback') return;
    // 回滚复核弹窗：挂载后自动点击「恢复此版本」，等弹窗出现再截图。
    const timer = window.setInterval(() => {
      const button = document.querySelector('[data-settings-rollback="hist_9b31"]') as HTMLButtonElement | null;
      if (button) { button.click(); window.clearInterval(timer); }
    }, 100);
    return () => window.clearInterval(timer);
  }, [screen]);
  if (screen === 'runlogs') {
    return <RunLogsViewer request={mockRequest} />;
  }
  if (screen === 'tagDictionary') {
    return <AdminCommunityTagDictionary request={mockRequest} />;
  }
  if (screen === 'rollback') {
    return <SettingsDiffView request={mockRequest} initialKeys={['checkin_reward_cycle_units']}
      initialKey="checkin_reward_cycle_units" initialHistory={historyItems as never} />;
  }
  return <AdminWelfare request={mockRequest} canAdjust />;
}

const container = document.getElementById('root')!;
createRoot(container).render(
  <div className="admin-root"><main className="admin-main" id="admin-main" style={{ padding: '0 24px 24px' }}><div className="admin-module"><Screen /></div></main></div>,
);
