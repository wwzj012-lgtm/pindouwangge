import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AdminRequest } from './adminRequest';
import {
  AdminGlobalSearch,
  SEARCH_GROUP_LABELS,
  SEARCH_GROUP_SECTIONS,
  isSearchInputAllowed,
  parseAdminSearch,
  searchDeeplink,
} from './AdminGlobalSearch';

const searchResponse = {
  users: { items: [{ uid: 'usr_11111111-2222-3333-4444-555555555555', email: 'a@test.invalid', displayName: '用户甲', isVip: true }], total: 1 },
  posts: { items: [{ id: 'post_bbxaaaaaa0000001', title: '拼豆小狗教程', authorUid: 'usr_x', publishedAt: 1700000000000, state: 'visible' }], total: 3 },
  codes: { items: [], total: 0 },
};

const okRequest: AdminRequest = async <T,>(path: string) => {
  expect(path).toContain('/api/admin/search?q=');
  return { ok: true, status: 200, data: searchResponse as unknown as T };
};

type Node = { type?: unknown; props: Record<string, any> };
const nodes = (tree: unknown): Node[] => Array.isArray(tree) ? tree.flatMap(nodes) : tree && typeof tree === 'object' && 'props' in tree ? [tree as Node, ...nodes((tree as Node).props.children)] : [];
const text = (tree: unknown): string => Array.isArray(tree) ? tree.map(text).join('') : tree && typeof tree === 'object' && 'props' in tree ? text((tree as Node).props.children) : typeof tree === 'string' || typeof tree === 'number' ? String(tree) : '';
const render = (props: Record<string, unknown>) => renderToStaticMarkup(React.createElement(AdminGlobalSearch, props as never));

describe('parseAdminSearch（严格解析）', () => {
  it('accepts well-formed groups and rejects malformed payloads', () => {
    expect(parseAdminSearch(searchResponse)).toEqual(searchResponse);
    expect(parseAdminSearch(null)).toBeNull();
    expect(parseAdminSearch({})).toBeNull();
    expect(parseAdminSearch({ users: { items: 'x', total: 0 } })).toBeNull();
    expect(parseAdminSearch({ users: { items: [], total: 0 }, posts: { items: [], total: 0 } })).toBeNull();
  });
});

describe('searchDeeplink（深链映射，URL 由 ⑩ hook 承载）', () => {
  it('maps each group to its module and prefixed query key', () => {
    expect(searchDeeplink('users', 'usr_1')).toEqual({ section: 'users', query: { u_q: 'usr_1' } });
    expect(searchDeeplink('posts', 'post_1')).toEqual({ section: 'community', query: { cm_q: 'post_1' } });
    expect(searchDeeplink('codes', 'PVTB-7D29-FK8S-7G4A')).toEqual({ section: 'codes', query: { cd_q: 'PVTB-7D29-FK8S-7G4A' } });
  });
  it('keeps group labels and target sections consistent', () => {
    expect(SEARCH_GROUP_LABELS.users).toBe('用户');
    expect(SEARCH_GROUP_SECTIONS.codes).toBe('兑换码管理');
  });
});

describe('isSearchInputAllowed（与后端白名单一致的预校验）', () => {
  it('allows uid/code/email/中文 and rejects injection characters', () => {
    expect(isSearchInputAllowed('usr_1234-5678')).toBe(true);
    expect(isSearchInputAllowed('PVTB-7D29-FK8S-7G4A')).toBe(true);
    expect(isSearchInputAllowed('拼豆小狗')).toBe(true);
    expect(isSearchInputAllowed('a@b.com')).toBe(true);
    expect(isSearchInputAllowed("x' OR 1=1--")).toBe(false);
    expect(isSearchInputAllowed('<script>')).toBe(false);
    expect(isSearchInputAllowed('a b')).toBe(false);
  });
});

describe('AdminGlobalSearch rendering', () => {
  it('renders the search box with the format-guide placeholder (ux-search)', () => {
    const html = render({ request: okRequest, onNavigate: () => {} });
    expect(html).toContain('data-admin-global-search');
    expect(html).toContain('data-admin-search-input');
    expect(html).toContain('全局搜索');
    // 批次 UI 精修 ①：placeholder 提示可搜格式。
    expect(html).toContain('搜索 UID / 邮箱 / 帖子 ID / 卡密');
    // SSR 首帧不渲染下拉（open=false，未交互）。
    expect(html).not.toContain('data-admin-search-panel');
  });

  it('runs a (debounced) query and renders grouped results with deep links', async () => {
    // hooks 垫片：useState 写回 slot、useEffect 同步执行（复用 RunLogsViewer.test 模式）。
    const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[] }));
    vi.mock('react', async importOriginal => ({ ...await importOriginal<typeof import('react')>(),
      useState: <T,>(initial: T | (() => T)) => {
        const slot = hooks.cursor++;
        if (!(slot in hooks.slots)) hooks.slots[slot] = typeof initial === 'function' && initial.length === 0 ? (initial as () => T)() : initial;
        return [hooks.slots[slot], (next: T | ((current: T) => T)) => { hooks.slots[slot] = typeof next === 'function' ? (next as (current: T) => T)(hooks.slots[slot] as T) : next; }];
      },
      useRef: <T,>(initial: T) => { const slot = hooks.cursor++; return (hooks.slots[slot] ??= { current: initial }); },
      useMemo: <T,>(calculate: () => T) => calculate(),
      useCallback: <T,>(callback: T) => callback,
      useEffect: (effect: () => unknown) => { const cleanup = effect(); return () => { if (typeof cleanup === 'function') cleanup(); }; },
    }));
    try {
      const calls: string[] = [];
      const echo: AdminRequest = async <T,>(path: string) => {
        calls.push(path);
        const q = decodeURIComponent(path.slice(path.indexOf('=') + 1));
        if (q === '拼豆') return { ok: true, status: 200, data: searchResponse as unknown as T };
        return { ok: true, status: 200, data: { users: { items: [], total: 0 }, posts: { items: [], total: 0 }, codes: { items: [], total: 0 } } as unknown as T };
      };
      const navigations: Array<[string, Record<string, string> | undefined]> = [];
      const props = { request: echo, onNavigate: (section: string, query?: Record<string, string>) => navigations.push([section, query]) };
      hooks.cursor = 0; hooks.slots = [];
      // 直调组件函数重建元素树（每次渲染 cursor 归零，复用同一组 hook slot）。
      const renderSearch = () => { hooks.cursor = 0; return AdminGlobalSearch(props as never); };
      let tree = renderSearch();
      // 模拟输入「拼豆」→ 300ms 防抖后发请求。
      const input = nodes(tree).find(node => node.props['data-admin-search-input'] !== undefined);
      expect(input).toBeTruthy();
      input!.props.onChange({ target: { value: '拼豆' } });
      tree = renderSearch();
      await new Promise(resolve => setTimeout(resolve, 380));
      expect(calls.some(path => path.includes('/api/admin/search?q='))).toBe(true);
      tree = renderSearch();
      const panel = nodes(tree).find(node => node.props['data-admin-search-panel']);
      expect(panel).toBeTruthy();
      expect(text(panel)).toContain('拼豆小狗教程');
      const userHit = nodes(panel).find(node => node.props['data-admin-search-hit-user']);
      expect(userHit).toBeTruthy();
      // 点击结果 → 深链跳转（u_q）。
      const hit = nodes(tree).find(node => node.props['data-admin-search-hit-user']);
      hit!.props.onClick();
      expect(navigations).toEqual([['users', { u_q: 'usr_11111111-2222-3333-4444-555555555555' }]]);
      // 「去模块查看全部」：每组尾按钮带当前搜索词深链；posts 组 → community（cm_q）。
      const moreButtons = nodes(tree).filter(node => node.props.className === 'admin-global-search-more');
      expect(moreButtons.length).toBe(2) /* users/posts 两组有查看全部（codes 空组无） */;
      moreButtons[1]!.props.onClick();
      expect(navigations.at(-1)).toEqual(['community', { cm_q: '拼豆' }]);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
