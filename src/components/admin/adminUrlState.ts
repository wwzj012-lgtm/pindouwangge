import { useCallback, useEffect, useState } from 'react';

/**
 * 批次 A（T02-3）：管理端模块级 URL 状态 hook（⑩ 的载体）。
 *
 * 序列化规范（架构文档 §0）：`<模块前缀>_<键>`，全小写前缀；保留名单
 * section/range/preset + limit/offset 禁用作新键。统一键：_q 搜索词、
 * _pg 页码（1 起）、_st 状态、_from/_to UTC 日期、_et 事件类型、_act 操作者、
 * _sort 排序。
 *
 * - readAdminUrlState：纯函数，非法值回默认（数字必须为非负整数）。
 * - pruneInvalidAdminUrlParams：纯函数，把回默认的非法参数从 URL 清掉
 *   （批次 C ⑩ URL 卫生：rl_pg=abc 之类不残留）。
 * - writeAdminUrlState：history.replaceState，不触发整页刷新；空串删参。
 * - useAdminUrlState：初始值读 URL，update 合并 patch 并写回 URL；
 *   popstate（浏览器前进/后退）时重读 URL 还原；挂载/popstate 时顺手清掉
 *   非法参数（URL 卫生）。
 */

export type AdminUrlValue = string | number;
/**
 * 泛型约束用宽松的 object 形状（具体接口没有 index signature）；
 * 内部读取时按 Record<string, AdminUrlValue> 处理并做防御性校验。
 */
export type AdminUrlSchema = Record<string, AdminUrlValue>;

/** 模块前缀白名单（全小写短码，来自架构文档前缀表；禁止与保留名单冲突）。 */
const RESERVED_KEYS = new Set(['section', 'range', 'preset', 'limit', 'offset']);

function assertPrefix(prefix: string): void {
  if (!/^[a-z]{1,4}$/.test(prefix)) {
    throw new Error(`adminUrlState 前缀必须为 1-4 位小写字母：${prefix}`);
  }
  if (RESERVED_KEYS.has(prefix)) {
    throw new Error(`adminUrlState 前缀与保留参数冲突：${prefix}`);
  }
}

function paramKey(prefix: string, key: string): string {
  if (!/^[a-z][a-z0-9_]*$/.test(key)) {
    throw new Error(`adminUrlState 键必须为小写字母开头的 [a-z0-9_]：${key}`);
  }
  return `${prefix}_${key}`;
}

function isValidRawValue(raw: string, fallback: AdminUrlValue): boolean {
  if (typeof fallback === 'number') {
    return /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) && Number(raw) >= 0;
  }
  return raw.length <= 200 && !/[\u0000-\u001f\u007f]/.test(raw);
}

/** 读取 + 收集回默认的非法键（供 URL 卫生清理）。 */
function collectAdminUrlState<S extends object>(
  search: string, prefix: string, defaults: S,
): { state: Record<string, AdminUrlValue>; invalidKeys: string[] } {
  const schema = defaults as AdminUrlSchema;
  const params = new URLSearchParams(search);
  const state = { ...defaults } as Record<string, AdminUrlValue>;
  const invalidKeys: string[] = [];
  for (const key of Object.keys(schema)) {
    const param = paramKey(prefix, key);
    const raw = params.get(param);
    if (raw === null) continue;
    const fallback = schema[key];
    if (isValidRawValue(raw, fallback)) state[key] = typeof fallback === 'number' ? Number(raw) : raw;
    else invalidKeys.push(param);
  }
  return { state, invalidKeys };
}

/**
 * 纯函数：从 query 串读取一个模块的 URL 状态。缺参/非法值回默认：
 * 数字键要求 /^\d+$/（页码类），字符串键取原值（长度 ≤200 防御性截断拒绝）。
 */
export function readAdminUrlState<S extends object>(search: string, prefix: string, defaults: S): S {
  assertPrefix(prefix);
  return collectAdminUrlState(search, prefix, defaults).state as S;
}

/**
 * 纯函数（批次 C ⑩ URL 卫生）：把回默认的非法参数从 query 串中删除，
 * 返回清理后的 search 串（含 `?`）；合法参数与其它模块/深链参数不动。
 */
export function pruneInvalidAdminUrlParams<S extends object>(search: string, prefix: string, defaults: S): string {
  assertPrefix(prefix);
  const { invalidKeys } = collectAdminUrlState(search, prefix, defaults);
  if (invalidKeys.length === 0) return search;
  const params = new URLSearchParams(search);
  for (const param of invalidKeys) params.delete(param);
  return `?${params.toString()}`;
}

/** 纯函数：把 patch 应用到 query 串并返回新的 query 串（不含 `?`）。空串/undefined 删参。 */
export function applyAdminUrlPatch<S extends object>(
  search: string, prefix: string, _defaults: S, patch: Partial<S>,
): string {
  assertPrefix(prefix);
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(patch) as Array<[string, AdminUrlValue | undefined]>) {
    const param = paramKey(prefix, key);
    if (value === undefined || value === '') params.delete(param);
    else params.set(param, String(value));
  }
  return params.toString();
}

/** history.replaceState 写回（SSR/测试环境无 window 时静默跳过）；不动 pathname 与既有深链参数。 */
export function writeAdminUrlState<S extends object>(
  prefix: string, _defaults: S, patch: Partial<S>,
): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const query = applyAdminUrlPatch(url.search, prefix, _defaults, patch);
  url.search = query;
  window.history.replaceState(window.history.state, '', url);
}

/** URL 卫生：把回默认的非法参数从当前地址清掉（replaceState，无窗口静默跳过）。 */
function pruneInvalidParamsInLocation<S extends object>(prefix: string, defaults: S): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const pruned = pruneInvalidAdminUrlParams(url.search, prefix, defaults);
  if (pruned === url.search) return;
  url.search = pruned;
  window.history.replaceState(window.history.state, '', url);
}

/** 逐键浅比较（页码钳页同值写回防抖：引用不变 → 不触发重渲染/重拉）。 */
function shallowEqualState(a: Record<string, AdminUrlValue>, b: Record<string, AdminUrlValue>): boolean {
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  return aKeys.every(key => a[key] === b[key]);
}

/**
 * 模块级 URL 状态 hook：`const [state, update] = useAdminUrlState('rl', { et: '', pg: 1 })`。
 * 初始值读当前 URL（非法回默认，并顺手把非法参数从 URL 清掉——批次 C ⑩ URL 卫生），
 * update 合并 patch、更新 React 状态并 replaceState 写回；
 * popstate 时重读 URL（AdminConsole 的 fromHistory 机制切换 section，同 section 内
 * 的参数变化由本 hook 自行还原）并同样清理非法参数。
 *
 * 批次 C 回归修复：patch 应用后与当前 state 浅相等时**直接返回原 state 引用**
 * （不 setState、不 replaceState）——钳页到当前页等同值写回不再产生新对象，
 * 消除「URL 状态对象 → 派生 query → load 身份 → effect 重拉」的抖动/死循环链。
 */
export function useAdminUrlState<S extends object>(
  prefix: string, defaults: S,
): [S, (patch: Partial<S>) => void] {
  assertPrefix(prefix);
  const [state, setState] = useState<S>(() =>
    typeof window === 'undefined' ? { ...defaults } : readAdminUrlState(window.location.search, prefix, defaults));
  // 浏览器前进/后退：URL 是唯一事实来源，重读还原；非法参数顺手清理。
  useEffect(() => {
    if (typeof window === 'undefined') return;
    pruneInvalidParamsInLocation(prefix, defaults);
    const popstate = () => {
      pruneInvalidParamsInLocation(prefix, defaults);
      setState(readAdminUrlState(window.location.search, prefix, defaults));
    };
    window.addEventListener('popstate', popstate);
    return () => window.removeEventListener('popstate', popstate);
    // defaults 是字面量对象，逐次渲染同一形状；为保持稳定依赖用 JSON 串做键。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefix, JSON.stringify(defaults)]);
  const update = useCallback((patch: Partial<S>) => {
    setState(current => {
      const merged = { ...current, ...patch } as Record<string, AdminUrlValue>;
      // 同值浅相等：返回原引用，不触发任何重渲染或 URL 写回。
      if (shallowEqualState(merged, current as Record<string, AdminUrlValue>)) return current;
      const next = merged as S;
      writeAdminUrlState(prefix, next, patch);
      return next;
    });
  }, [prefix]);
  return [state, update];
}
