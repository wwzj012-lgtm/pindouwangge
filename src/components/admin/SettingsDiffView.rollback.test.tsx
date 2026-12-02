/**
 * SettingsDiffView 配置一键回滚（批次 A ④）：恢复按钮 → 复核弹窗（展示将被
 * 覆盖的红绿 diff）→ 确认执行（POST 幂等键）→ 成功后刷新列表 + 顶部提示。
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SettingsDiffView, type SettingHistoryItem } from './SettingsDiffView';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const historyItems: SettingHistoryItem[] = [{
  id: 'h2',
  actorUid: 'admin',
  action: 'settings.upsert',
  targetType: 'system_setting',
  key: 'checkin_reward_cycle_units',
  before: [400, 400],
  after: [400, 500],
  note: '调整签到奖励',
  createdAt: 1700000000000,
}, {
  id: 'h1',
  actorUid: 'admin',
  action: 'settings.upsert',
  targetType: 'system_setting',
  key: 'checkin_reward_cycle_units',
  before: null,
  after: [400, 400],
  note: '首次创建',
  createdAt: 1600000000000,
}];

function buttonByText(text: string): HTMLButtonElement {
  const hit = [...document.querySelectorAll('button')].find(node => node.textContent?.includes(text));
  if (!hit) throw new Error('Button missing: ' + text);
  return hit as HTMLButtonElement;
}

async function flush(times = 3): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await act(async () => { await Promise.resolve(); });
  }
}

describe('SettingsDiffView 配置一键回滚', () => {
  it('renders 恢复此版本 only for rows with a before snapshot, and hides the dialog until clicked', async () => {
    const request = vi.fn(async (path: string) => {
      if (path.startsWith('/api/admin/system-settings/history')) {
        return { ok: true, status: 200, data: { items: historyItems, total: 2, limit: 50, offset: 0 } };
      }
      return { ok: true, status: 200, data: { items: [{ key: 'checkin_reward_cycle_units', value: [400, 500] }], total: 1, limit: 100, offset: 0 } };
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(<SettingsDiffView request={request as never} initialKeys={['checkin_reward_cycle_units']}
        initialKey="checkin_reward_cycle_units" initialHistory={historyItems} />);
    });
    roots.push(root);
    await flush();
    // h2 有 before → 可恢复；h1（首次创建，before=null）没有恢复按钮。
    expect(document.querySelector('[data-settings-rollback="h2"]')).toBeTruthy();
    expect(document.querySelector('[data-settings-rollback="h1"]')).toBeNull();
    expect(document.querySelector('[data-settings-rollback-diff]')).toBeNull();
  });

  it('opens the review dialog with the overwrite diff and posts an idempotent rollback', async () => {
    const postBodies: unknown[] = [];
    const historyRequests: string[] = [];
    const request = vi.fn(async (path: string, init?: { method?: string; body?: string }) => {
      if (path.startsWith('/api/admin/system-settings/history')) {
        historyRequests.push(path);
        return { ok: true, status: 200, data: { items: historyItems, total: 2, limit: 50, offset: 0 } };
      }
      if (path.startsWith('/api/admin/system-settings/rollback') && init?.method === 'POST') {
        postBodies.push(JSON.parse(init.body!));
        return { ok: true, status: 200, data: { rolledBack: true, key: 'checkin_reward_cycle_units', historyId: 'h2' } };
      }
      return { ok: true, status: 200, data: { items: [{ key: 'checkin_reward_cycle_units', value: [400, 500] }], total: 1, limit: 100, offset: 0 } };
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(<SettingsDiffView request={request as never} initialKeys={['checkin_reward_cycle_units']}
        initialKey="checkin_reward_cycle_units" initialHistory={historyItems} />);
    });
    roots.push(root);
    await flush();

    act(() => { buttonByText('恢复此版本').click(); });
    await flush(4);
    // 复核弹窗出现，且展示「当前值 → 快照 before」的红绿行 diff（行级 +/− 标记）。
    const dialogDiff = document.querySelector('[data-settings-rollback-diff="h2"]');
    expect(dialogDiff).toBeTruthy();
    expect(dialogDiff!.textContent).toContain('400');
    expect(dialogDiff!.textContent).toContain('500');
    expect(dialogDiff!.querySelectorAll('.admin-diff-row--removed').length).toBeGreaterThan(0);
    expect(dialogDiff!.querySelectorAll('.admin-diff-row--added').length).toBeGreaterThan(0);

    const historyCountBefore = historyRequests.length;
    act(() => { buttonByText('确认恢复').click(); });
    await flush(5);
    expect(postBodies).toHaveLength(1);
    const body = postBodies[0] as { key: string; historyId: string; idempotencyKey: string };
    expect(body.key).toBe('checkin_reward_cycle_units');
    expect(body.historyId).toBe('h2');
    expect(body.idempotencyKey.length).toBeGreaterThan(8);
    // 成功后刷新历史列表并显示顶部提示。
    expect(historyRequests.length).toBeGreaterThan(historyCountBefore);
    expect(document.body.textContent).toContain('已恢复配置 checkin_reward_cycle_units 到历史版本 h2');
  });

  it('surfaces server rejection without closing the dialog', async () => {
    const request = vi.fn(async (path: string, init?: { method?: string; body?: string }) => {
      if (path.startsWith('/api/admin/system-settings/rollback') && init?.method === 'POST') {
        return { ok: false, status: 409, error: '当前配置已是该版本，无需回滚' };
      }
      if (path.startsWith('/api/admin/system-settings/history')) {
        return { ok: true, status: 200, data: { items: historyItems, total: 2, limit: 50, offset: 0 } };
      }
      return { ok: true, status: 200, data: { items: [{ key: 'checkin_reward_cycle_units', value: [400, 500] }], total: 1, limit: 100, offset: 0 } };
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(<SettingsDiffView request={request as never} initialKeys={['checkin_reward_cycle_units']}
        initialKey="checkin_reward_cycle_units" initialHistory={historyItems} />);
    });
    roots.push(root);
    await flush();
    act(() => { buttonByText('恢复此版本').click(); });
    await flush(4);
    act(() => { buttonByText('确认恢复').click(); });
    await flush(4);
    expect(document.body.textContent).toContain('当前配置已是该版本');
    expect(document.querySelector('[data-settings-rollback-diff="h2"]')).toBeTruthy();
  });
});
