/**
 * 批次 C 回归修复护栏：钳页/渲染抖动不得触发无限重拉。
 *
 * 背景：C 批 ⑩ 把 codes 查询从 useState 改为 URL 状态（cd_ 前缀）后，loadCodes
 * 依赖了每渲染新建的派生 query 对象 → 每次渲染重拉 → mock fetch 立即 resolve 的
 * 浏览器测试（virtual-time-budget）永不 settle，Chrome spawnSync ETIMEDOUT。
 * 本测试在 Node 层钉住：mock 请求计数 >50 直接抛错（死循环即测试失败），
 * 修复后 codes 请求必须收敛到初始 1 次 + 钳页场景恰好 2 次。
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AdminLogsCodes } from './AdminLogsCodes';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

async function flush(times = 6): Promise<void> {
  for (let index = 0; index < times; index += 1) await act(async () => { await Promise.resolve(); });
}

describe('codes 列表请求收敛（死循环回归护栏）', () => {
  it('stable filters: codes request settles at exactly one call (钳页到当前页不得重拉)', async () => {
    const calls: string[] = [];
    const request = vi.fn(async (path: string) => {
      calls.push(path);
      if (calls.length > 50) throw new Error('refetch loop detected (>50 calls)');
      const url = new URL('https://worker.test' + path);
      if (url.pathname === '/api/admin/codes') {
        return { ok: true, status: 200, data: { items: [], total: 5, page: Number(url.searchParams.get('page')), limit: 20 } };
      }
      if (url.pathname === '/api/admin/code-redemptions') {
        return { ok: true, status: 200, data: { items: [], total: 3, page: 1, limit: 20 } };
      }
      return { ok: true, status: 200, data: { items: [], total: 0 } };
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => { root.render(<AdminLogsCodes mode="codes" request={request as never} />); });
    roots.push(root);
    await flush();
    await flush();
    const codesCalls = calls.filter(path => path.startsWith('/api/admin/codes?'));
    expect(codesCalls).toHaveLength(1); /* 筛选/渲染抖动不得重拉 codes（修复前每渲染一次请求，死循环） */
  });

  it('clamp: URL cd_pg=2 with shrinking total rereads last page exactly once', async () => {
    const calls: string[] = [];
    const request = vi.fn(async (path: string) => {
      calls.push(path);
      if (calls.length > 50) throw new Error('refetch loop detected (>50 calls)');
      const url = new URL('https://worker.test' + path);
      if (url.pathname === '/api/admin/codes') {
        return { ok: true, status: 200, data: { items: [], total: 5, page: Number(url.searchParams.get('page')), limit: 20 } };
      }
      if (url.pathname === '/api/admin/code-redemptions') {
        return { ok: true, status: 200, data: { items: [], total: 3, page: 1, limit: 20 } };
      }
      return { ok: true, status: 200, data: { items: [], total: 0 } };
    });
    // 深链 cd_pg=2：total=5 → lastPage=1 → 钳页回 1，恰好一次重拉后收敛。
    window.history.replaceState(null, '', '/admin?section=codes&cd_pg=2');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => { root.render(<AdminLogsCodes mode="codes" request={request as never} />); });
    roots.push(root);
    await flush();
    await flush();
    const codesCalls = calls.filter(path => path.startsWith('/api/admin/codes?'));
    expect(codesCalls).toHaveLength(2); /* 初始 page=2 + 钳页 page=1 各一次，之后必须收敛 */
    expect(new URL('https://x' + codesCalls.at(-1)!).searchParams.get('page')).toBe('1');
    expect(window.location.search).toContain('cd_pg=1');
    // 再 flush 一轮：不得有任何追加请求。
    const after = calls.length;
    await flush();
    expect(calls.length).toBe(after);
  });
});
