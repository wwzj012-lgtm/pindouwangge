import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminCommunityPosts } from '../../src/components/admin/AdminCommunityPosts';
import { AdminAnnouncementsConfig } from '../../src/components/admin/AdminAnnouncementsConfig';
import '../../src/components/admin/admin.css';

/**
 * 批次 C 截图 fixture（证据工具，非测试）：按 ?screen= 挂载对应模块，
 * 全部数据来自内存 mock，无任何真实网络请求。暗色模式本期不接线（用户调整）。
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

const announcements = {
  items: [
    { id: 'ann_m1', title: '春节活动：全站积分双倍', body: '活动正文…', status: 'published', pinned: true, audience: 'all', publishAt: now, expireAt: null, createdAt: now, updatedAt: now },
    { id: 'ann_m2', title: '新版拼豆画布上线公告', body: '功能说明…', status: 'published', audience: 'all', publishAt: now - 86_400_000, expireAt: null, createdAt: now - 86_400_000, updatedAt: now },
    { id: 'ann_m3', title: '2025 年度服务说明（历史公告）', body: '历史正文…', status: 'published', audience: 'all', publishAt: now - 90 * 86_400_000, expireAt: null, createdAt: now - 90 * 86_400_000, updatedAt: now },
  ],
  total: 3, limit: 20, offset: 0,
};

const metrics = {
  items: [
    { id: 'ann_m1', reach: 4127, clicks: 389, ctr: 389 / 4127 },
    { id: 'ann_m2', reach: 1520, clicks: 0, ctr: null },
    { id: 'ann_m3', reach: null, clicks: null, ctr: null },
  ],
  total: 3, limit: 100, offset: 0, sort: 'created',
};

const mockRequest: any = async (path: string): Promise<any> => {
  const url = new URL('https://worker.test' + path);
  const p = url.pathname;
  if (p === '/api/admin/community/review-queue') return ok({ items: queueItems, total: queueItems.length, limit: 20, offset: 0 });
  if (p === '/api/admin/reports') return ok({ items: [], total: 0, limit: 20, offset: 0 });
  if (p === '/api/admin/announcements') return ok(announcements);
  if (p === '/api/admin/announcements/metrics') return ok(metrics);
  if (p === '/api/admin/community/review/batch') return ok({ total: 2, succeeded: 2, failed: [], action: 'reject' });
  return ok({ items: [], total: 0 });
};

function AutoRun({ step }: { step: string }) {
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (step === 'review') {
        const checks = [...document.querySelectorAll('[data-review-check]')] as HTMLInputElement[];
        const unchecked = checks.filter(input => !input.checked);
        if (unchecked.length >= 2) {
          // 原生 click 翻转 checkbox，触发 React onChange（勾选进状态 → 批量条出现）。
          unchecked[0]!.click();
          unchecked[1]!.click();
          window.clearInterval(timer);
        }
      }
      if (step === 'reject-dialog') {
        const button = document.querySelector('[data-batch-action=\'reject\']') as HTMLButtonElement | undefined;
        if (button) { button.click(); window.clearInterval(timer); }
      }
    }, 140);
    return () => window.clearInterval(timer);
  }, [step]);
  return null;
}

function Screen() {
  const screen = new URLSearchParams(window.location.search).get('screen') ?? 'metrics';
  if (screen === 'review') {
    return <><AutoRun step="review" /><AdminCommunityPosts request={mockRequest} /></>;
  }
  if (screen === 'reject-dialog') {
    return <><AutoRun step="review" /><AutoRun step="reject-dialog" /><AdminCommunityPosts request={mockRequest} /></>;
  }
  return <AdminAnnouncementsConfig mode="announcements" request={mockRequest} />;
}

// AuthContext 由构建脚本 mock（见 batchC-screens.mjs）。
const container = document.getElementById('root')!;
createRoot(container).render(
  <div className="admin-root"><main className="admin-main" id="admin-main" style={{ padding: '24px', position: 'relative' }}><Screen /></main></div>,
);
