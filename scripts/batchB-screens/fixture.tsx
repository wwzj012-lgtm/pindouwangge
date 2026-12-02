import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { AdminApiResult, AdminRequest } from '../../src/components/admin/adminRequest';
import { AdminGlobalSearch } from '../../src/components/admin/AdminGlobalSearch';
import { UserDrillPanel } from '../../src/components/admin/AdminUserDrill';
import { ErrorEventsPanel } from '../../src/components/admin/ErrorEventsPanel';
import '../../src/components/admin/admin.css';

/**
 * 批次 B 截图 fixture（证据工具，非测试）：按 ?screen= 挂载对应模块，
 * 全部数据来自内存 mock，无任何真实网络请求。
 */

const ok = (data: unknown): AdminApiResult<unknown> => ({ ok: true, status: 200, data });

const searchResponse = {
  users: {
    items: [
      { uid: 'usr_11111111-2222-3333-4444-555555555555', email: 'alice@example.com', displayName: '拼豆爱好者·Alice', isVip: true },
      { uid: 'usr_8f2c91d0-aaaa-bbbb-cccc-dddddddddddd', email: 'ali02@example.com', displayName: 'Ali 的拼豆日记', isVip: false },
    ],
    total: 2,
  },
  posts: {
    items: [
      { id: 'post_bbxaaaaaa0000001', title: '拼豆小狗教程（附图纸）', authorUid: 'usr_11111111', publishedAt: Date.UTC(2026, 0, 12), state: 'visible' },
      { id: 'post_bbxbbbbbb0000002', title: '拼豆小猫挂件', authorUid: 'usr_8f2c91d0', publishedAt: Date.UTC(2026, 0, 10), state: 'hidden' },
    ],
    total: 2,
  },
  codes: {
    items: [{ code: 'PVTB-7D29-FK8S-7G4A', days: 30, redeemedAt: Date.UTC(2026, 0, 11), userUid: 'usr_8f2c91d0' }],
    total: 1,
  },
};

const drillData: Record<string, unknown> = {
  '/api/admin/users/drill/works': { items: [
    { id: 'w1', title: '拼豆小狗 29×29', width: 29, height: 29, totalBeads: 841, thumbnailUrl: null, status: 1, createdAt: Date.UTC(2026, 0, 12) },
    { id: 'w2', title: '海豚挂件 58×58（草稿）', width: 58, height: 58, totalBeads: 3364, thumbnailUrl: null, status: 0, createdAt: Date.UTC(2026, 0, 8) },
  ], total: 2, limit: 50, offset: 0 },
  '/api/admin/users/drill/posts': { items: [
    { id: 'post_bbxaaaaaa0000001', title: '拼豆小狗教程（附图纸）', publishedAt: Date.UTC(2026, 0, 12), state: 'visible', visibility: 1, likeCount: 23 },
  ], total: 1, limit: 50, offset: 0 },
  '/api/admin/users/drill/moderation': { items: [
    { id: 'm1', action: 'users.suspend', operatorUid: 'op_4f21c7', detail: '刷屏行为，暂停 7 天', occurredAt: Date.UTC(2025, 11, 30) },
    { id: 'm2', action: 'users.unban', operatorUid: null, detail: '解除限制', occurredAt: Date.UTC(2025, 11, 25) },
  ], total: 2, limit: 50, offset: 0 },
  '/api/admin/users/drill/ledger': { items: [
    { id: 'l3', operationId: 'op_3', entryKind: 'GRANT', deltaAvailableUnits: 50, deltaHeldUnits: 0, referenceType: 'welfare', referenceId: 'rule_signup_20', createdAt: Date.UTC(2026, 0, 12) },
    { id: 'l2', operationId: 'op_2', entryKind: 'SETTLE', deltaAvailableUnits: -120, deltaHeldUnits: 0, referenceType: 'generation', referenceId: 'w1', createdAt: Date.UTC(2026, 0, 11) },
    { id: 'l1', operationId: 'op_1', entryKind: 'GRANT', deltaAvailableUnits: 300, deltaHeldUnits: 0, referenceType: 'welfare', referenceId: 'rule_manual_cny', createdAt: Date.UTC(2026, 0, 5) },
  ], total: 3, limit: 50, offset: 0, serverBalance: { availableUnits: 230, heldUnits: 0, ledgerNet: 230 } },
};

const errorEvents = { items: [
  { id: 'err_a1', source: 'worker-api', errorCode: 'HTTP_500', message: 'Handler returned server error', fingerprint: 'HTTP_500:POST /api/credits/completion/complete', context: { route: '/api/credits/completion/complete', status: 500, durationMs: 843 }, requestId: 'req_a1', userUid: 'usr_11111111', occurredAt: Date.UTC(2026, 0, 12, 3, 21), resolvedAt: null },
  { id: 'err_a2', source: 'worker-api', errorCode: 'UNHANDLED_EXCEPTION', message: 'Unhandled Worker request error', fingerprint: 'UNHANDLED_EXCEPTION:GET /api/community/posts', context: { route: '/api/community/posts' }, requestId: 'req_a2', userUid: null, occurredAt: Date.UTC(2026, 0, 12, 2, 4), resolvedAt: null },
  { id: 'err_a3', source: 'worker-api', errorCode: 'HTTP_429', message: 'Handler returned server error', fingerprint: 'HTTP_429:POST /api/redeem-code', context: {}, requestId: 'req_a3', userUid: null, occurredAt: Date.UTC(2026, 0, 11, 22, 10), resolvedAt: Date.UTC(2026, 0, 11, 23, 0) },
], total: 3, limit: 30, offset: 0, resolved: 'all' };

const mockRequest: AdminRequest = async <T,>(path: string): Promise<AdminApiResult<T>> => {
  const url = new URL('https://worker.test' + path);
  if (url.pathname === '/api/admin/search') return ok(searchResponse) as unknown as AdminApiResult<T>;
  if (url.pathname in drillData) return ok(drillData[url.pathname]) as unknown as AdminApiResult<T>;
  if (url.pathname === '/api/admin/error-events') return ok(errorEvents) as unknown as AdminApiResult<T>;
  if (url.pathname === '/api/admin/error-events/resolve') return ok({ resolved: true, id: 'err_a1' }) as unknown as AdminApiResult<T>;
  return ok({ items: [], total: 0 }) as unknown as AdminApiResult<T>;
};

function AutoClick({ selector }: { selector: string }) {
  useEffect(() => {
    const timer = window.setInterval(() => {
      const hit = document.querySelector(selector) as HTMLButtonElement | null;
      if (hit) { hit.click(); window.clearInterval(timer); }
    }, 120);
    return () => window.clearInterval(timer);
  }, [selector]);
  return null;
}

function AutoType({ value }: { value: string }) {
  useEffect(() => {
    const timer = window.setInterval(() => {
      const input = document.querySelector('[data-admin-search-input]') as HTMLInputElement | null;
      if (input) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
        window.clearInterval(timer);
      }
    }, 120);
    return () => window.clearInterval(timer);
  }, [value]);
  return null;
}

function Screen() {
  const screen = new URLSearchParams(window.location.search).get('screen') ?? 'search';
  if (screen === 'drill') {
    return <><AutoClick selector="[data-user-drill-tab='ledger']" /><UserDrillPanel request={mockRequest} uid="usr_11111111-2222-3333-4444-555555555555" /></>;
  }
  if (screen === 'errors') {
    // 直接落到 all 视图并打开复核弹窗：自动点「标记已解决」。
    return <><AutoClick selector="[data-error-resolve='err_a1']" /><ErrorEventsPanel request={mockRequest} /></>;
  }
  return <><AutoType value="拼豆" /><AdminGlobalSearch request={mockRequest} onNavigate={() => {}} /></>;
}

const container = document.getElementById('root')!;
createRoot(container).render(
  <div className="admin-root"><main className="admin-main" id="admin-main" style={{ padding: '24px', position: 'relative' }}><Screen /></main></div>,
);
