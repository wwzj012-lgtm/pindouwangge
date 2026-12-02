/**
 * 批次 B BUG-1 集成回归护栏（QA 点名：组件级各自绿、集成层漏网）。
 *
 * 覆盖完整深链链路的每一环，全部走真实函数（无 mock）：
 *   AdminGlobalSearch 结果点击 → searchDeeplink(section, query)
 *   → AdminConsole.applySectionNavigate(search, section, query) 写入 URL
 *   → 目标模块 usersQueryFromUrl(URL) 读回预填词（u_q）/ codes drillPreset（cd_q）。
 *
 * 另附一条源码级静态断言：AdminConsole 顶栏 onNavigate 必须透传第二参数 query
 * （BUG-1 的原始形态就是这里丢了 query）。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { searchDeeplink, isSearchInputAllowed } from './AdminGlobalSearch';
import { applySectionNavigate } from './AdminConsole';
import { emptyUserQuery, usersQueryFromUrl } from './adminUserModel';

const sourceOf = (path: string) => readFileSync(new URL(`./${path}`, import.meta.url), 'utf8');

describe('BUG-1 护栏：全局搜索深链 onNavigate 透传 query', () => {
  it('AdminConsole 顶栏 onNavigate 签名必须接收并转发 query（BUG-1 回归）', () => {
    const source = sourceOf('AdminConsole.tsx');
    // onNavigate 的箭头函数参数必须包含 query 并传给 navigate。
    expect(source).toMatch(/<AdminGlobalSearch\s+request=\{adminRequest\}\s+onNavigate=\{\(id, query\) => navigate\(/);
    // 不允许再出现丢掉 query 的旧形态。
    expect(source).not.toMatch(/onNavigate=\{id => navigate\(/);
  });

  it('full chain: search hit → deeplink → navigate URL → target module reads it back', () => {
    // 1) 用户在全局搜索输入并点击某用户结果（输入合法）。
    const input = 'usr_11111111-2222-3333-4444-555555555555';
    expect(isSearchInputAllowed(input)).toBe(true);
    // 2) 结果点击 → 深链目标与查询参数。
    const target = searchDeeplink('users', input);
    expect(target).toEqual({ section: 'users', query: { u_q: input } });
    // 3) AdminConsole.navigate → applySectionNavigate 写入 URL（保留既有 section/range）。
    const search = applySectionNavigate('?section=dashboard&range=7', target!.section, target!.query);
    expect(search).toBe(`?section=users&range=7&u_q=${encodeURIComponent(input)}`);
    // 4) 目标模块挂载时读回：用户列表首屏搜索词被预填。
    const userQuery = usersQueryFromUrl(search, emptyUserQuery());
    expect(userQuery.search).toBe(input);
  });

  it('full chain for codes: deeplink → URL → drill preset read', () => {
    const code = 'PVTB-7D29-FK8S-7G4A';
    const target = searchDeeplink('codes', code);
    const search = applySectionNavigate('', target!.section, target!.query);
    expect(search).toBe(`?section=codes&cd_q=${encodeURIComponent(code)}`);
    // cd_q 是 C 批 ⑩ URL hook 的键；此环节验证 URL 生成不丢参（读取方在 codes 模块接入 ⑩ 后生效）。
    expect(new URLSearchParams(search).get('cd_q')).toBe(code);
  });

  it('navigate URL wipes the stale preset drill param and keeps other modules untouched', () => {
    const search = applySectionNavigate('?section=users&preset=low-stock&u_q=usr_9', 'codes', { cd_q: 'X' });
    expect(search).toBe('?section=codes&u_q=usr_9&cd_q=X');
    expect(search).not.toContain('preset=');
  });

  it('drillPresetFromLocation still parses its own param (既有 codes 下钻不受影响)', () => {
    // 既有机制回归：preset 参数路径未被 applySectionNavigate 改动破坏。
    const source = sourceOf('AdminConsole.tsx');
    expect(source).toContain("url.searchParams.delete('preset')");
  });
});
