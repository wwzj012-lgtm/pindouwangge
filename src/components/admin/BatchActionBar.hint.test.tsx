/**
 * 批次 UI 精修 ④：批量驳回理由就地校验（onBlur 出现提示、chips 即填即解除、
 * 理由为空时确认主按钮禁用）。
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BatchActionBar } from './BatchActionBar';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = '';
});

function buttonByText(text: string): HTMLButtonElement {
  const hit = [...document.querySelectorAll('button')].find(node => node.textContent?.includes(text));
  if (!hit) throw new Error('Button missing: ' + text);
  return hit as HTMLButtonElement;
}

async function flush(times = 3): Promise<void> {
  for (let index = 0; index < times; index += 1) await act(async () => { await Promise.resolve(); });
}

describe('批量驳回理由就地校验（批次 UI 精修 ④）', () => {
  it('shows the 11px inline hint after blur on empty reason, chips fill clears it, confirm stays disabled while empty', async () => {
    const onRun = vi.fn(async () => ({ outcome: { total: 2, succeeded: 2, failed: [] } }));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(<BatchActionBar
        selectedCount={2}
        actions={[{ key: 'reject', label: '驳回', requiresReason: true }]}
        onRun={onRun}
        onClear={() => {}}
        reasonTemplates={['图片与内容不符', '重复灌水内容']} />);
    });
    roots.push(root);

    // 打开驳回确认框。
    act(() => { buttonByText('驳回').click(); });
    await flush(2);

    const textarea = document.querySelector('[data-batch-reason]') as HTMLTextAreaElement;
    const confirm = buttonByText('确认驳回');
    // 初始：未 touch 时无提示，但确认按钮因理由为空而禁用。
    expect(document.querySelector('[data-batch-reason-hint]')).toBeNull();
    expect(confirm.disabled).toBe(true);

    // onBlur（未填写）→ 11px 行内提示出现；确认按钮仍禁用。
    act(() => { textarea.focus(); textarea.blur(); });
    await flush(2);
    const hint = document.querySelector('[data-batch-reason-hint]');
    expect(hint).toBeTruthy();
    expect(hint!.textContent).toBe('请选择模板或填写原因');
    expect(buttonByText('确认驳回').disabled).toBe(true);

    // chips 点击即填即解除：提示消失、确认按钮启用。
    act(() => { (document.querySelector('[data-batch-template="图片与内容不符"]') as HTMLButtonElement).click(); });
    await flush(2);
    expect((document.querySelector('[data-batch-reason]') as HTMLTextAreaElement).value).toBe('图片与内容不符');
    expect(document.querySelector('[data-batch-reason-hint]')).toBeNull();
    expect(buttonByText('确认驳回').disabled).toBe(false);
  });
});
