/**
 * adminUrlState（批次 A T02-3）：纯函数解析/序列化 + hook 往返。
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAdminUrlState, readAdminUrlState, applyAdminUrlPatch, pruneInvalidAdminUrlParams } from './adminUrlState';
import { emptyUserQuery, usersQueryFromUrl } from './adminUserModel';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  window.history.replaceState(null, '', '/admin');
});

describe('readAdminUrlState（纯函数解析）', () => {
  const defaults = { et: '', act: '', pg: 1 };

  it('reads prefixed keys and keeps absent params at defaults', () => {
    const state = readAdminUrlState('?rl_et=checkin&rl_from=2026-01-01&rl_pg=2', 'rl',
      { et: '', act: '', from: '', to: '', pg: 1 });
    expect(state).toEqual({ et: 'checkin', act: '', from: '2026-01-01', to: '', pg: 2 });
  });

  it('falls back to defaults for malformed numbers instead of throwing', () => {
    expect(readAdminUrlState('?rl_pg=abc', 'rl', defaults).pg).toBe(1);
    expect(readAdminUrlState('?rl_pg=-3', 'rl', defaults).pg).toBe(1);
    expect(readAdminUrlState('?rl_pg=1e9', 'rl', defaults).pg).toBe(1);
    expect(readAdminUrlState('?rl_pg=3', 'rl', defaults).pg).toBe(3);
  });

  it('rejects control characters and overlong strings silently to defaults', () => {
    expect(readAdminUrlState('?rl_et=' + encodeURIComponent('a\u0000b'), 'rl', defaults).et).toBe('');
    expect(readAdminUrlState('?rl_et=' + 'x'.repeat(201), 'rl', defaults).et).toBe('');
    expect(readAdminUrlState('?rl_et=' + 'x'.repeat(200), 'rl', defaults).et).toBe('x'.repeat(200));
  });

  it('does not let one module read another module prefix', () => {
    const state = readAdminUrlState('?ol_act=someone', 'rl', defaults);
    expect(state.act).toBe('');
  });

  it('rejects malformed prefixes (保留名单 section/range/preset 均超 4 位，先被长度规则拦下)', () => {
    expect(() => readAdminUrlState('', 'range', defaults)).toThrow(/1-4 位/);
    expect(() => readAdminUrlState('', 'BAD', defaults)).toThrow(/小写字母/);
    expect(() => readAdminUrlState('', 'toolongprefix', defaults)).toThrow(/1-4 位/);
  });
});

describe('applyAdminUrlPatch（纯函数序列化）', () => {
  const defaults = { q: '', sort: '', pg: 1 };

  it('writes prefixed keys without touching other params or deep links', () => {
    const query = applyAdminUrlPatch('?section=runLogs&range=7&preset=low-stock', 'td', defaults, { q: '花', pg: 3 });
    expect(query).toBe('section=runLogs&range=7&preset=low-stock&td_q=' + encodeURIComponent('花') + '&td_pg=3');
  });

  it('deletes params on empty-string/undefined patches (URL 卫生)', () => {
    const query = applyAdminUrlPatch('?td_q=%E8%8A%B1&td_sort=name', 'td', defaults, { q: '', sort: undefined });
    expect(query).toBe('');
  });

  it('keeps the roundtrip stable: write → read returns the same state', () => {
    const query = applyAdminUrlPatch('', 'td', defaults, { q: '海豚', sort: 'usage_asc', pg: 2 });
    expect(readAdminUrlState('?' + query, 'td', { q: '', sort: '', pg: 1 }))
      .toEqual({ q: '海豚', sort: 'usage_asc', pg: 2 });
  });
});

describe('update 同值浅相等（批次 C 回归修复：钳页到当前页不重渲染/不重拉）', () => {
  it('returns the same state reference on identical patch — React bails out, no rerender, no URL rewrite', async () => {
    let probeUpdate: ((patch: Partial<{ pg: number; q: string }>) => void) | null = null;
    let latestState: { pg: number; q: string } | null = null;
    function Probe() {
      const [state, update] = useAdminUrlState('pp', { pg: 1, q: '' });
      probeUpdate = update;
      latestState = state;
      return null;
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => { root.render(<Probe />); });
    roots.push(root);
    const stateAfterMount = latestState;
    expect(stateAfterMount).toEqual({ pg: 1, q: '' });

    // 同值钳页：pg 已是 1，update({pg:1}) 必须返回同一引用（React bailout 前提）。
    // 注意 React 允许 bailout 前再渲染组件自身一次，故不断言渲染次数，只断言引用恒等。
    act(() => { probeUpdate!({ pg: 1 }); });
    expect(latestState).toBe(stateAfterMount);
    expect(window.location.search).not.toContain('pp_pg=');

    // 真变：pg:2 → 新引用 + URL 写回。
    act(() => { probeUpdate!({ pg: 2 }); });
    expect(latestState).not.toBe(stateAfterMount);
    expect(latestState).toEqual({ pg: 2, q: '' });
    expect(window.location.search).toContain('pp_pg=2');
    const stateAfterChange = latestState;

    // 再同值：pg:2 → 引用恒等（钳页抖动链在此被切断）。
    act(() => { probeUpdate!({ pg: 2 }); });
    expect(latestState).toBe(stateAfterChange);
    expect(window.location.search).toContain('pp_pg=2');
  });
});

describe('usersQueryFromUrl（全局搜索 u_q 深链承接）', () => {
  it('prefills the user list search from ?u_q once', () => {
    expect(usersQueryFromUrl('?section=users&u_q=usr_1', emptyUserQuery()).search).toBe('usr_1');
    expect(usersQueryFromUrl('', emptyUserQuery()).search).toBe('');
  });
});

describe('pruneInvalidAdminUrlParams（批次 C ⑩ URL 卫生）', () => {
  it('drops params that fell back to defaults, keeps valid ones and other modules', () => {
    const defaults = { et: '', pg: 1 };
    expect(pruneInvalidAdminUrlParams('?rl_et=x&rl_pg=abc', 'rl', defaults)).toBe('?rl_et=x');
    expect(pruneInvalidAdminUrlParams('?rl_pg=3&td_q=%E8%8A%B1', 'rl', defaults)).toBe('?rl_pg=3&td_q=%E8%8A%B1');
    expect(pruneInvalidAdminUrlParams('?rl_pg=3&section=runLogs', 'rl', defaults)).toBe('?rl_pg=3&section=runLogs');
    expect(pruneInvalidAdminUrlParams('?rl_et=a\u0000b', 'rl', defaults)).toBe('?');
  });
});

describe('useAdminUrlState（hook 往返）', () => {
  it('initializes from the URL, merges patches, writes back with replaceState and no reload', async () => {
    window.history.replaceState(null, '', '/admin?bw_q=%E8%B5%8C');
    let latest: { q: string; sort: string } | null = null;
    let update: ((patch: Partial<{ q: string; sort: string }>) => void) | null = null;

    function Consumer() {
      const [state, setState] = useAdminUrlState('bw', { q: '', sort: '' });
      latest = state;
      update = setState;
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => { root.render(<Consumer />); });
    roots.push(root);
    expect(latest).toEqual({ q: '赌', sort: '' });

    act(() => { update!({ sort: 'word', q: '博' }); });
    expect(latest).toEqual({ q: '博', sort: 'word' });
    expect(window.location.search).toBe('?bw_q=' + encodeURIComponent('博') + '&bw_sort=word');
    // replaceState 不产生导航（history 长度不变、无 popstate 触发的整页刷新）。
    expect(window.location.pathname).toBe('/admin');
  });

  it('restores state from the URL on popstate (前进/后退还原)', async () => {
    window.history.replaceState(null, '', '/admin?bw_q=%E8%B5%8C');
    let latest: { q: string; sort: string } | null = null;

    function Consumer() {
      const [state] = useAdminUrlState('bw', { q: '', sort: '' });
      latest = state;
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => { root.render(<Consumer />); });
    roots.push(root);
    expect(latest).toEqual({ q: '赌', sort: '' });

    window.history.replaceState(null, '', '/admin?bw_sort=word');
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(latest).toEqual({ q: '', sort: 'word' });
  });
});
