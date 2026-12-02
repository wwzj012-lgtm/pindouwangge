import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminCommunityPosts } from '../../src/components/admin/AdminCommunityPosts';
import { AdminGlobalSearch } from '../../src/components/admin/AdminGlobalSearch';
import { ErrorEventsPanel } from '../../src/components/admin/ErrorEventsPanel';
import '../../src/components/admin/admin.css';

/**
 * 批次 UI 精修截图 fixture（证据工具，非测试）：按 ?screen= 挂载对应模块，
 * 全部数据来自内存 mock，无任何真实网络请求。
 */

const ok = (data: unknown) => ({ ok: true, status: 200, data });

const now = Date.UTC(2026, 0, 12);
const queueItems = [1, 2, 3].map(index => ({
  postId: `post_bcxqueue000000${index}`,
  title: `待审核帖 ${index}：拼豆作品分享`,
  description: '描述内容…',
  author: { uid: `usr_${index}`, displayName: `用户${index}` },
  state: 'pending',
  reviewSource: index === 2 ? 'report' : 'banned_word',
  reviewNote: index === 2 ? '举报命中' : '违禁词命中',
  queuedAt: now - index * 1000,
  version: 1,
  publicationToken: `tok_${index}`,
  imageUrl: `/api/admin/community-posts/asset?id=post_bcxqueue000000${index}`,
  tags: ['拼豆'],
  publishedAt: now,
  withdrawnAt: null,
  visibility: 'public',
  reason: '机审命中',
}));

const emptySearch = { users: { items: [], total: 0 }, posts: { items: [], total: 0 }, codes: { items: [], total: 0 } };
const filledSearch = { users: { items: [], total: 0 }, posts: { items: [], total: 0 }, codes: { items: [], total: 0 } };

const mockRequest: any = async (path: string): Promise<any> => {
  const url = new URL('https://worker.test' + path);
  const p = url.pathname;
  if (p === '/api/admin/community/review-queue') return ok({ items: queueItems, total: queueItems.length, limit: 20, offset: 0 });
  if (p === '/api/admin/reports') return ok({ items: [], total: 0, limit: 20, offset: 0 });
  if (p === '/api/admin/search') return ok(emptySearch);
  if (p === '/api/admin/error-events') return ok({ items: [], total: 0, limit: 30, offset: 0, resolved: 'open' });
  return ok({ items: [], total: 0 });
};

function AutoType({ value, selector = '[data-admin-search-input]' }: { value: string; selector?: string }) {
  useEffect(() => {
    const timer = window.setInterval(() => {
      const input = document.querySelector(selector) as HTMLInputElement | null;
      if (input) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
        window.clearInterval(timer);
      }
    }, 120);
    return () => window.clearInterval(timer);
  }, [value, selector]);
  return null;
}

function AutoClick({ selector, matchText }: { selector?: string; matchText?: string }) {
  useEffect(() => {
    const timer = window.setInterval(() => {
      let hit: HTMLElement | null = null;
      if (selector) hit = document.querySelector(selector);
      else if (matchText) hit = [...document.querySelectorAll('button')].find(node => node.textContent?.includes(matchText)) ?? null;
      if (hit) { (hit as HTMLButtonElement).click(); window.clearInterval(timer); }
    }, 140);
    return () => window.clearInterval(timer);
  }, [selector, matchText]);
  return null;
}

/** 勾选两条并等待批量浮条真实出现（React 并发调度在虚拟时间下的 settle 竞态防护）。 */
function CheckTwo() {
  useEffect(() => {
    let clicks = 0;
    // 诊断探针：把浮条/勾选状态写到顶层 title（--dump-dom 只 dump 顶层 frame）。
    const probe = window.setInterval(() => {
      try {
        const bar = document.querySelector('[data-batch-bar]') as HTMLElement | null;
        const rect = bar?.getBoundingClientRect();
        const state = `BAR=${Boolean(bar)} RECT=${rect ? `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)}x${Math.round(rect.height)}` : 'none'} VIS=${rect && rect.height > 0 ? 'yes' : 'no'} CHK=${document.querySelectorAll('[data-review-check]:checked').length} CLICKS=${clicks}`;
        if (window.parent && window.parent !== window) (window.parent as any).document.title = state;
        (window as any).__probe = state;
      } catch { /* 跨 frame 受限时忽略 */ }
    }, 200);
    const timer = window.setInterval(() => {
      // 勾满 2 条（浮条出现后继续把第 2 条勾上），截图呈现「已选 2 项」。
      if (document.querySelectorAll('[data-review-check]:checked').length >= 2) { window.clearInterval(timer); return; }
      if (clicks > 40) { window.clearInterval(timer); return; }
      const checks = [...document.querySelectorAll('[data-review-check]')] as HTMLInputElement[];
      const unchecked = checks.filter(input => !input.checked);
      if (unchecked.length >= 1) { unchecked[0]!.click(); clicks += 1; }
    }, 150);
    return () => { window.clearInterval(timer); window.clearInterval(probe); };
  }, []);
  return null;
}

function Screen() {
  const screen = new URLSearchParams(window.location.search).get('screen') ?? 'errors-empty';
  if (screen === 'review-390') {
    return <><CheckTwo /><AdminCommunityPosts request={mockRequest} /></>;
  }
  if (screen === 'reject-hint') {
    return <>
      <CheckTwo />
      {/* 勾选出现浮条 → 点「驳回」打开确认框 → blur 空 textarea 触发行内提示。 */}
      <AutoClick matchText="驳回" />
      <AutoBlur />
      <AdminCommunityPosts request={mockRequest} />
    </>;
  }
  if (screen === 'search-empty') {
    return <><AutoType value="zzz" /><AdminGlobalSearch request={mockRequest} onNavigate={() => {}} /></>;
  }
  return <ErrorEventsPanel request={mockRequest} />;
}

function AutoBlur() {
  useEffect(() => {
    const timer = window.setInterval(() => {
      const textarea = document.querySelector('[data-batch-reason]') as HTMLTextAreaElement | null;
      if (textarea) { textarea.focus(); textarea.blur(); window.clearInterval(timer); }
    }, 140);
    return () => window.clearInterval(timer);
  }, []);
  return null;
}

// AuthContext 由构建脚本 mock（batchUidx-screens.mjs）。
const container = document.getElementById('root')!;
createRoot(container).render(
  <div className="admin-root"><main className="admin-main" id="admin-main" style={{ padding: '24px', position: 'relative' }}><Screen /></main></div>,
);
