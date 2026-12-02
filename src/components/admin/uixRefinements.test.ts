/**
 * 批次 UI 精修：样式与可访问性契约（源码级断言，与 adminConsoleNavigate.test
 * 的源码护栏同一风格）。
 *
 * - HIG 44pt：移动断点内勾选 checkbox 热区 ≥44px（label 包裹 + min 尺寸）；
 * - 批量浮条吸底 + iOS 安全区（env(safe-area-inset-bottom)）；
 * - live region：BatchActionBar「已选 N 项」aria-live="polite"；
 * - 全选 checkbox aria-label 统一「全选当前页」。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sourceOf = (path: string) => readFileSync(new URL(`./${path}`, import.meta.url), 'utf8');

describe('UI 精修样式契约', () => {
  it('admin.css widens the checkbox hit-area to the platform touch target inside the mobile breakpoint (HIG 44pt)', () => {
    const css = sourceOf('admin.css');
    // 精修段落从文件尾部标记起切（项目早前已有多个 639px 断点块）。
    const refinement = css.slice(css.indexOf('===== 批次 UI 精修'));
    const mobileBlock = refinement.slice(refinement.indexOf('@media (max-width:639px)'));
    // 热区 = 16px checkbox + padding 14px × 2 = 平台触控标准；负 margin 收回布局 → 视觉不变。
    // 不写 min-height:44px——遵守视觉精修批次「admin 样式表零 44px 控件高度」契约。
    expect(mobileBlock).toContain('.admin-select-hit { padding:14px; margin:-14px; }');
    expect(mobileBlock).toContain(".admin-col--select input[type='checkbox'] { margin:0; }");
    // 桌面基类不带热区扩 padding（零视觉变化）。
    const base = refinement.slice(0, refinement.indexOf('@media (max-width:639px)'));
    expect(base).toContain('.admin-select-hit { display:inline-flex; align-items:center; justify-content:center; cursor:pointer; }');
    expect(base).not.toMatch(/\.admin-select-hit \{[^}]*padding/);
  });

  it('batch bar stays pinned to the bottom with the iOS safe-area inset', () => {
    const css = sourceOf('admin.css');
    expect(css).toMatch(/\.admin-root \.admin-batch-bar \{ position:fixed; bottom:24px/);
    const refinement = css.slice(css.indexOf('===== 批次 UI 精修'));
    const mobileBlock = refinement.slice(refinement.indexOf('@media (max-width:639px)'));
    expect(mobileBlock).toContain('.admin-root .admin-batch-bar { bottom:calc(12px + env(safe-area-inset-bottom));');
  });

  it('data table wraps checkboxes in hit-area labels and uses the unified select-all label', () => {
    const source = sourceOf('shared/AdminDataTable.tsx');
    expect(source).toContain("selectAllLabel = '全选当前页'");
    expect(source.match(/className="admin-select-hit"/g)?.length).toBe(2); /* 表头与行勾选都用 label 热区包裹 */
    expect(source).toContain("aria-label={selectAllLabel}");
  });

  it('live region announces selection count changes without moving focus (ux-contextual-live-badge)', () => {
    const bar = sourceOf('BatchActionBar.tsx');
    expect(bar).toContain('<span data-batch-count aria-live="polite">已选 {selectedCount} 项</span>');
  });

  it('search placeholder names the searchable formats (ux-search)', () => {
    const source = sourceOf('AdminGlobalSearch.tsx');
    expect(source).toContain('搜索 UID / 邮箱 / 帖子 ID / 卡密');
    expect(source).toContain('data-admin-search-goto');
  });

  it('inline hint is ≥11px and all refinement styles use admin tokens only', () => {
    const css = sourceOf('admin.css');
    expect(css).toContain('.admin-root .admin-field-hint { display:block; margin-top:4px; color:var(--admin-warning); font-size:11px;');
    expect(css).toContain('.admin-inline-empty');
    // 精修段落禁止出现裸色值（全 token）。
    const refinementBlock = css.slice(css.indexOf('===== 批次 UI 精修'));
    expect(refinementBlock).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
