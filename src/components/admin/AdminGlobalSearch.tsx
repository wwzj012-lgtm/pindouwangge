import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type { AdminRequest } from './adminRequest';
import { dateText } from './adminUserModel';

/**
 * 批次 B ⑤：管理端顶栏全局搜索。
 *
 * GET /api/admin/search?q=<1..64>，服务端按输入格式预判路由（UID/帖子 ID/卡密/
 * 邮箱精确 + 3 路并行前缀兜底），每组 ≤5 + total。前端只渲染分组下拉：
 * 空结果显示空态而非整页空白；点击结果或「去 XX 模块查看全部」跳对应模块
 * 深链（u_q/cm_q/cd_q 由 ⑩ URL 状态规范承载）。
 */

export interface AdminSearchUserItem { uid: string; email: string | null; displayName: string | null; isVip: boolean }
export interface AdminSearchPostItem { id: string; title: string; authorUid: string | null; publishedAt: number | null; state: string }
export interface AdminSearchCodeItem { code: string; days: number; redeemedAt: number | null; userUid: string | null }

export interface AdminSearchResponse {
  users: { items: AdminSearchUserItem[]; total: number };
  posts: { items: AdminSearchPostItem[]; total: number };
  codes: { items: AdminSearchCodeItem[]; total: number };
}

/** 严格解析服务端返回：结构不符返回 null（不当作空结果冒充成功）。 */
export function parseAdminSearch(data: unknown): AdminSearchResponse | null {
  if (!data || typeof data !== 'object') return null;
  const candidate = data as Partial<AdminSearchResponse>;
  const isGroup = (group: unknown): boolean =>
    Boolean(group) && typeof group === 'object' && Array.isArray((group as { items?: unknown }).items)
    && typeof (group as { total?: unknown }).total === 'number';
  if (!isGroup(candidate.users) || !isGroup(candidate.posts) || !isGroup(candidate.codes)) return null;
  return candidate as AdminSearchResponse;
}

/** 深链映射：结果 → 目标模块 + URL 查询参数（模块前缀规范，C 批 URL hook 承载）。 */
export function searchDeeplink(group: 'users' | 'posts' | 'codes', id: string): { section: string; query: Record<string, string> } | null {
  switch (group) {
    case 'users': return { section: 'users', query: { u_q: id } };
    case 'posts': return { section: 'community', query: { cm_q: id } };
    case 'codes': return { section: 'codes', query: { cd_q: id } };
    default: return null;
  }
}

export const SEARCH_GROUP_LABELS: Record<keyof AdminSearchResponse, string> = {
  users: '用户',
  posts: '帖子',
  codes: '卡密',
};

export const SEARCH_GROUP_SECTIONS: Record<keyof AdminSearchResponse, string> = {
  users: '用户管理',
  posts: '社区内容',
  codes: '兑换码管理',
};

/** 输入预校验（与后端白名单一致）：格式外非法字符不发请求，直接空态。 */
export function isSearchInputAllowed(value: string): boolean {
  return /^[\w@.\-\u4e00-\u9fff]+$/.test(value);
}

interface SearchState {
  query: string;
  result: AdminSearchResponse | null;
  loading: boolean;
  error: string;
}

export function AdminGlobalSearch({ request, onNavigate }: {
  request: AdminRequest;
  onNavigate: (section: string, query?: Record<string, string>) => void;
}) {
  const [draft, setDraft] = useState('');
  const [state, setState] = useState<SearchState>({ query: '', result: null, loading: false, error: '' });
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const epoch = useRef(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; epoch.current++; }, []);

  const run = useCallback(async (raw: string) => {
    const q = raw.trim();
    const version = ++epoch.current;
    if (!q || q.length > 64 || !isSearchInputAllowed(q)) {
      setState({ query: q, result: null, loading: false, error: '' });
      return;
    }
    setState({ query: q, result: null, loading: true, error: '' });
    try {
      const result = await request<AdminSearchResponse>('/api/admin/search?q=' + encodeURIComponent(q));
      if (!alive.current || version !== epoch.current) return;
      if (result.ok && result.data) {
        const parsed = parseAdminSearch(result.data);
        if (parsed) { setState({ query: q, result: parsed, loading: false, error: '' }); return; }
        setState({ query: q, result: null, loading: false, error: '搜索结果格式无效，请重试。' });
        return;
      }
      setState({ query: q, result: null, loading: false, error: (result.status === 403 ? '搜索被服务端拒绝（403）：' : '搜索失败：') + (result.error ?? '请重试') });
    } catch {
      if (alive.current && version === epoch.current) setState({ query: q, result: null, loading: false, error: '搜索请求失败，请检查网络后重试。' });
    }
  }, [request]);

  // 300ms 防抖：输入停顿后自动搜索；Enter 立即执行。
  useEffect(() => {
    const q = draft.trim();
    if (!q) { epoch.current++; setState({ query: '', result: null, loading: false, error: '' }); return; }
    const timer = setTimeout(() => void run(q), 300);
    return () => clearTimeout(timer);
  }, [draft, run]);

  // 点击组件外关闭下拉（SSR/测试环境无 document 时跳过）。
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const go = (group: 'users' | 'posts' | 'codes', id: string) => {
    const target = searchDeeplink(group, id);
    if (!target) return;
    setOpen(false);
    onNavigate(target.section, target.query);
  };

  const hasResult = Boolean(state.result);
  const showDropdown = open && (state.loading || Boolean(state.error) || hasResult || Boolean(state.query));

  return <div className="admin-global-search" ref={rootRef} data-admin-global-search>
    <label className="admin-global-search-box">
      <Search aria-hidden="true" />
      <input data-admin-search-input value={draft} maxLength={64}
        placeholder="搜索 UID / 邮箱 / 帖子 ID / 卡密"
        aria-label="全局搜索"
        onFocus={() => setOpen(true)}
        onChange={event => { setDraft(event.target.value); setOpen(true); }}
        onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); void run(draft); }
          if (event.key === 'Escape') setOpen(false);
        }} />
    </label>
    {showDropdown && <div className="admin-global-search-panel" data-admin-search-panel role="dialog" aria-label="全局搜索结果">
      {state.loading && <p className="admin-global-search-status" role="status">正在搜索「{state.query}」…</p>}
      {!state.loading && state.error && <p className="admin-field-error" role="alert">{state.error}</p>}
      {!state.loading && !state.error && hasResult && state.result && (['users', 'posts', 'codes'] as const).map(group => {
        const groupData = state.result![group];
        return <section className="admin-global-search-group" key={group} data-admin-search-group={group}>
          <h3>{SEARCH_GROUP_LABELS[group]}<small>{groupData.total > 0 ? `共 ${groupData.total} 条` : ''}</small></h3>
          {groupData.items.length === 0
            ? <p className="admin-global-search-empty">没有匹配{SEARCH_GROUP_LABELS[group]}</p>
            : <ul>
              {group === 'users' && (groupData.items as AdminSearchUserItem[]).map(item => (
                <li key={item.uid}>
                  <button type="button" data-admin-search-hit-user={item.uid} onClick={() => go('users', item.uid)}>
                    <strong>{item.displayName ?? item.email ?? item.uid}</strong>
                    <small>{item.email ?? '无邮箱'}{item.isVip ? ' · VIP' : ''}</small>
                  </button>
                </li>
              ))}
              {group === 'posts' && (groupData.items as AdminSearchPostItem[]).map(item => (
                <li key={item.id}>
                  <button type="button" data-admin-search-hit-post={item.id} onClick={() => go('posts', item.id)}>
                    <strong>{item.title}</strong>
                    <small>{dateText(item.publishedAt)} · {item.state === 'visible' ? '可见' : item.state === 'hidden' ? '已下架' : item.state}</small>
                  </button>
                </li>
              ))}
              {group === 'codes' && (groupData.items as AdminSearchCodeItem[]).map(item => (
                <li key={item.code}>
                  <button type="button" data-admin-search-hit-code={item.code} onClick={() => go('codes', item.code)}>
                    <strong className="admin-mono">{item.code}</strong>
                    <small>{item.days}天{item.redeemedAt ? ` · 已兑换 ${dateText(item.redeemedAt)}` : ' · 未兑换'}</small>
                  </button>
                </li>
              ))}
            </ul>}
          {groupData.total > 0 && <button type="button" className="admin-global-search-more"
            onClick={() => go(group, state.query)}>去{SEARCH_GROUP_SECTIONS[group]}查看全部（{groupData.total}）</button>}
        </section>;
      })}
      {!state.loading && !state.error && hasResult && state.result
        && state.result.users.total === 0 && state.result.posts.total === 0 && state.result.codes.total === 0
        && <div className="admin-global-search-empty-guide" data-admin-search-empty>
          <p>未找到匹配——试试完整 UID（usr_ 开头）、邮箱、帖子 ID（post_ 开头）或卡密。</p>
          <div className="admin-global-search-guide-links">
            <button type="button" data-admin-search-goto="users" onClick={() => { setOpen(false); onNavigate('users'); }}>去用户管理</button>
            <button type="button" data-admin-search-goto="posts" onClick={() => { setOpen(false); onNavigate('community'); }}>去社区内容</button>
            <button type="button" data-admin-search-goto="codes" onClick={() => { setOpen(false); onNavigate('codes'); }}>去兑换码管理</button>
          </div>
        </div>}
    </div>}
  </div>;
}
