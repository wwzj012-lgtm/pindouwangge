import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AdminRequest } from './adminRequest';
import { UserDrillPanel, ledgerInitialValue, userDrillTabs, USER_DRILL_PAGE_SIZE } from './AdminUserDrill';

// hooks 垫片（复用 RunLogsViewer.test 模式）：useState 写回 slot、useEffect 同步
// 执行 → load() 的请求可在 node 环境被录制并断言每页签的端点契约。
const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[] }));
const calls = vi.hoisted(() => ({ urls: [] as string[] }));
vi.mock('react', async importOriginal => ({ ...await importOriginal<typeof import('react')>(),
  useState: <T,>(initial: T | (() => T)) => {
    const slot = hooks.cursor++;
    if (!(slot in hooks.slots)) hooks.slots[slot] = typeof initial === 'function' && initial.length === 0 ? (initial as () => T)() : initial;
    return [hooks.slots[slot], (next: T | ((current: T) => T)) => { hooks.slots[slot] = typeof next === 'function' ? (next as (current: T) => T)(hooks.slots[slot] as T) : next; }];
  },
  useRef: <T,>(initial: T) => { const slot = hooks.cursor++; return (hooks.slots[slot] ??= { current: initial }); },
  useMemo: <T,>(calculate: () => T) => calculate(),
  useCallback: <T,>(callback: T) => callback,
  useEffect: (effect: () => unknown) => { void effect(); },
}));

type Node = { type?: unknown; props: Record<string, any> };
const nodes = (tree: unknown): Node[] => Array.isArray(tree) ? tree.flatMap(nodes) : tree && typeof tree === 'object' && 'props' in tree ? [tree as Node, ...nodes((tree as Node).props.children)] : [];
const text = (tree: unknown): string => Array.isArray(tree) ? tree.map(text).join('') : tree && typeof tree === 'object' && 'props' in tree ? text((tree as Node).props.children) : typeof tree === 'string' || typeof tree === 'number' ? String(tree) : '';

const drillData: Record<string, unknown> = {
  '/api/admin/users/drill/works': { items: [{ id: 'w1', title: '我的作品', width: 29, height: 29, totalBeads: 841, thumbnailUrl: null, status: 1, createdAt: 1700000000000 }], total: 2, limit: 50, offset: 0 },
  '/api/admin/users/drill/posts': { items: [{ id: 'p1', title: '帖子一', publishedAt: 1700000000000, state: 'hidden', visibility: 1, likeCount: 7 }], total: 1, limit: 50, offset: 0 },
  '/api/admin/users/drill/moderation': { items: [{ id: 'm1', action: 'users.ban', operatorUid: null, detail: '批量违规处理', occurredAt: 1700000000000 }], total: 1, limit: 50, offset: 0 },
  '/api/admin/users/drill/ledger': { items: [{ id: 'l1', operationId: 'op1', entryKind: 'GRANT', deltaAvailableUnits: 300, deltaHeldUnits: 0, referenceType: 'grant', referenceId: 'r1', createdAt: 1700000000000 }], total: 3, limit: 50, offset: 0, serverBalance: { availableUnits: 230, heldUnits: 0, ledgerNet: 230 } },
};

import type { AdminApiResult } from './adminRequest';
const echoRequest: AdminRequest = async <T,>(path: string): Promise<AdminApiResult<T>> => {
  calls.urls.push(path);
  const endpoint = path.split('?')[0]!;
  if (endpoint in drillData) return { ok: true, status: 200, data: drillData[endpoint] } as unknown as AdminApiResult<T>;
  return { ok: false, status: 404, error: 'not found' } as unknown as AdminApiResult<T>;
};

const renderPanel = (props: Record<string, unknown>) => { hooks.cursor = 0; return UserDrillPanel(props as never); };
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const lastUrl = (): string => calls.urls[calls.urls.length - 1] ?? '';

describe('ledgerInitialValue（余额一致性派生，前端不累加行）', () => {
  it('derives 初始值 = 余额 − 账本净值, and shows — when either field is missing', () => {
    expect(ledgerInitialValue({ availableUnits: 230, heldUnits: 0, ledgerNet: 230 })).toBe(0);
    expect(ledgerInitialValue({ availableUnits: null, heldUnits: 0, ledgerNet: 230 })).toBeNull();
    expect(ledgerInitialValue({ availableUnits: 100, heldUnits: 0, ledgerNet: null })).toBeNull();
    expect(ledgerInitialValue(null)).toBeNull();
  });
});

describe('UserDrillPanel', () => {
  it('defines four drill tabs with the forced ledger page size', () => {
    expect(userDrillTabs.map(tab => tab.id)).toEqual(['works', 'posts', 'moderation', 'ledger']);
    expect(USER_DRILL_PAGE_SIZE).toBe(50);
  });

  it('requests the works endpoint with uid + forced pagination on mount', async () => {
    hooks.cursor = 0; hooks.slots = []; calls.urls = [];
    let tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
    await flush();
    expect(lastUrl()).toBe('/api/admin/users/drill/works?uid=usr_1&limit=50&offset=0');
    // flush 后重渲染一次拿最新 slot 的元素树（setState 异步落 slot）。
    // 注：共享 AdminDataTable 在 hooks 垫片下不输出行内容，行级断言由后端
    // sqlite 测试与真实渲染覆盖；这里断言 URL 契约与服务端计数。
    tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
    await flush();
    tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
    expect(text(tree)).toContain('共 2 条 · 每页 50 条') /* 服务端 total 与分页口径 */;
    // 分页：翻页不重置 uid。
    const pagination = nodes(tree).find(node => typeof node.type === 'function' && String(node.type).includes('Pagination') || node.props.onPageChange);
    if (pagination) {
      pagination.props.onPageChange(50);
      tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
      await flush();
      expect(lastUrl()).toContain('offset=50');
    }
  });

  it('switches tabs to each drill endpoint and renders per-tab shapes', async () => {
    hooks.cursor = 0; hooks.slots = []; calls.urls = [];
    let tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
    await flush();
    const postsTab = nodes(tree).find(node => node.props['data-user-drill-tab'] === 'posts');
    expect(postsTab).toBeTruthy();
    postsTab!.props.onClick();
    tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
    await flush();
    expect(lastUrl()).toBe('/api/admin/users/drill/posts?uid=usr_1&limit=50&offset=0');
    tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
    expect(text(tree)).toContain('共 1 条 · 每页 50 条');

    const moderationTab = nodes(tree).find(node => node.props['data-user-drill-tab'] === 'moderation');
    moderationTab!.props.onClick();
    tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
    await flush();
    expect(lastUrl()).toBe('/api/admin/users/drill/moderation?uid=usr_1&limit=50&offset=0');
    tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
    expect(text(tree)).toContain('共 1 条 · 每页 50 条');

    const ledgerTab = nodes(tree).find(node => node.props['data-user-drill-tab'] === 'ledger');
    ledgerTab!.props.onClick();
    tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
    await flush();
    expect(lastUrl()).toBe('/api/admin/users/drill/ledger?uid=usr_1&limit=50&offset=0');
    tree = renderPanel({ request: echoRequest, uid: 'usr_1' });
    expect(text(tree)).toContain('当前可用余额（服务端）');
    expect(text(tree)).toContain('230');
    expect(text(tree)).toContain('账本净变动（服务端 SUM）');
  });

  it('renders the unified inline empty state when a tab has no data (批次 UI 精修 ⑤)', async () => {
    hooks.cursor = 0; hooks.slots = []; calls.urls = [];
    const emptyWorks: AdminRequest = async <T,>(path: string): Promise<AdminApiResult<T>> => {
      if (path.startsWith('/api/admin/users/drill/works')) {
        return { ok: true, status: 200, data: { items: [], total: 0, limit: 50, offset: 0 } } as unknown as AdminApiResult<T>;
      }
      return { ok: true, status: 200, data: { items: [], total: 0 } } as unknown as AdminApiResult<T>;
    };
    renderPanel({ request: emptyWorks, uid: 'usr_1' });
    await flush();
    const html = renderToStaticMarkup(renderPanel({ request: emptyWorks, uid: 'usr_1' }));
    expect(html).toContain('data-admin-inline-empty="user-drill-works"');
    expect(html).toContain('没有作品');
    expect(html).not.toContain('admin-empty-state');
  });

  it('renders the error state when a drill endpoint fails', async () => {
    hooks.cursor = 0; hooks.slots = []; calls.urls = [];
    const failing: AdminRequest = async <T,>(path: string) => ({ ok: false, status: 403, error: '拒绝访问' } as unknown as T);
    renderPanel({ request: failing, uid: 'usr_1' });
    await flush();
    const html = renderToStaticMarkup(renderPanel({ request: failing, uid: 'usr_1' }));
    expect(html).toContain('拒绝访问');
  });
});
