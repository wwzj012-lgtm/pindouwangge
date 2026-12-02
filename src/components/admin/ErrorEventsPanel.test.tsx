/**
 * ErrorEventsPanel（批次 B ⑦）：列表（默认 open）、筛选进 URL（er_ 前缀）、
 * 标记已解决（成功刷新 + 409 防重复标记文案透出）。
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ErrorEventsPanel, errorEventsQuery, errorEventUrlDefaults, resolvedLabel, resolvedTone } from './ErrorEventsPanel';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

const item = (patch: Partial<{ id: string; resolvedAt: number | null }> = {}) => ({
  id: patch.id ?? 'err_1',
  source: 'worker-api',
  errorCode: 'HTTP_500',
  message: 'Handler returned server error',
  fingerprint: 'HTTP_500:GET /api/x',
  context: { route: '/api/x' },
  requestId: 'req_1',
  userUid: null,
  occurredAt: 1_700_000_000_000,
  resolvedAt: patch.resolvedAt ?? null,
});

const page = (items: unknown[]) => ({ items, total: items.length, limit: 30, offset: 0, resolved: 'open' });

function buttonByText(text: string): HTMLButtonElement {
  const hit = [...document.querySelectorAll('button')].find(node => node.textContent?.includes(text));
  if (!hit) throw new Error('Button missing: ' + text);
  return hit as HTMLButtonElement;
}

async function flush(times = 4): Promise<void> {
  for (let index = 0; index < times; index += 1) await act(async () => { await Promise.resolve(); });
}

describe('errorEventsQuery / 状态徽标（纯函数）', () => {
  it('serializes the er_ URL contract with strict validation', () => {
    expect(errorEventsQuery(errorEventUrlDefaults, 30, 0)).toBe('?limit=30&offset=0&resolved=open');
    expect(errorEventsQuery({ st: 'all', from: '2026-02-01', to: '2026-02-02', pg: 2 }, 50, 50))
      .toBe('?limit=50&offset=50&resolved=all&from=2026-02-01&to=2026-02-02');
    expect(errorEventsQuery({ st: 'bogus', from: '20260201', to: '', pg: 1 }, 30, 0))
      .toBe('?limit=30&offset=0&resolved=open') /* 非法状态回 open，非法日期不进 URL */;
  });
  it('derives status badge tone/label from resolvedAt', () => {
    expect(resolvedLabel({ resolvedAt: null })).toBe('未处理');
    expect(resolvedTone({ resolvedAt: null })).toBe('warning');
    expect(resolvedLabel({ resolvedAt: 1 })).toBe('已解决');
    expect(resolvedTone({ resolvedAt: 1 })).toBe('success');
  });
});

describe('ErrorEventsPanel 流程', () => {
  async function rendered(request: ReturnType<typeof vi.fn>): Promise<void> {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => { root.render(<ErrorEventsPanel request={request as never} />); });
    roots.push(root);
    await flush();
  }

  it('loads open events by default and marks one resolved with reload + notice', async () => {
    const request = vi.fn(async (path: string, init?: { method?: string; body?: string }) => {
      if (path.startsWith('/api/admin/error-events/resolve') && init?.method === 'POST') {
        expect(JSON.parse(init.body!)).toEqual({ id: 'err_1' });
        return { ok: true, status: 200, data: { resolved: true, id: 'err_1' } };
      }
      if (path.startsWith('/api/admin/error-events?')) {
        expect(path).toContain('resolved=open');
        return { ok: true, status: 200, data: page([item(), item({ id: 'err_2' })]) };
      }
      throw new Error('unexpected path ' + path);
    });
    await rendered(request);
    expect(document.body.textContent).toContain('HTTP_500');
    expect(document.querySelector('[data-error-resolve="err_1"]')).toBeTruthy();
    // 已解决行不出现「标记已解决」按钮（本 fixture 全未解决）。

    act(() => { buttonByText('标记已解决').click(); });
    await flush(2);
    // 复核弹窗 → 确认标记。
    act(() => { buttonByText('确认标记').click(); });
    await flush(4);
    expect(document.querySelector('[data-error-row="err_1"]')).toBeTruthy();
    expect(document.body.textContent).toContain('已标记解决');
    expect(request.mock.calls.filter(([path, init]) => String(path).startsWith('/api/admin/error-events/resolve') && init?.method === 'POST')).toHaveLength(1);
  });

  it('surfaces the 409 anti-double-mark message without reloading silently', async () => {
    const request = vi.fn(async (path: string, init?: { method?: string }) => {
      if (path.startsWith('/api/admin/error-events/resolve') && init?.method === 'POST') {
        return { ok: false, status: 409, error: '该错误事件已解决，不可重复标记' };
      }
      return { ok: true, status: 200, data: page([item({ resolvedAt: 1_700_000_001_000 })]) };
    });
    await rendered(request);
    // 已解决行：按钮不可点（disabled ✓ 图标）。
    expect(document.querySelector('[data-error-resolve="err_1"]')).toBeNull();
    // 切到 all 状态看未解决行（通过 URL 状态钩子直接设不现实，改用 resolved fixture 空行方案）：
    // 直接渲染第二个 fixture（未解决行 + 服务端 409）。
    const request2 = vi.fn(async (path: string, init?: { method?: string }) => {
      if (path.startsWith('/api/admin/error-events/resolve') && init?.method === 'POST') {
        return { ok: false, status: 409, error: '该错误事件已解决，不可重复标记' };
      }
      return { ok: true, status: 200, data: page([item()]) };
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => { root.render(<ErrorEventsPanel request={request2 as never} />); });
    roots.push(root);
    await flush();
    act(() => { buttonByText('标记已解决').click(); });
    await flush(2);
    act(() => { buttonByText('确认标记').click(); });
    await flush(3);
    expect(document.body.textContent).toContain('不可重复标记');
    expect(request2.mock.calls.filter(([path, init]) => String(path).startsWith('/api/admin/error-events/resolve'))).toHaveLength(1);
  });

  it('shows the healthy empty state for open with no events', async () => {
    const request = vi.fn(async (path: string) => ({ ok: true, status: 200, data: page([]) }));
    await rendered(request);
    expect(document.body.textContent).toContain('没有未处理错误');
  });
});
