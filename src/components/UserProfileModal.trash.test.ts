import { beforeEach, describe, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({ cursor: 0, slots: [] as unknown[], effects: [] as unknown[][] }));
const auth = vi.hoisted(() => ({ currentUser: { uid: 'user-1', displayName: 'User one' } as { uid: string; displayName?: string } | null }));
const history = vi.hoisted(() => ({
  getUserExportedPatterns: vi.fn(async () => []), getPatternProject: vi.fn(), getExportedPatternPreview: vi.fn(async () => null),
  normalizePatternTitle: vi.fn((value: string) => value.trim()), patternDeletionActions: vi.fn(() => []),
  requiresExplicitCloudBinding: vi.fn(() => false), retryPatternCloudSync: vi.fn(), renameExportedPattern: vi.fn(),
  deleteCloudExportedPatternAndLocal: vi.fn(), deleteLocalExportedPatternCopy: vi.fn(), markExportedPatternPublished: vi.fn(async () => null),
  getTrashedPatterns: vi.fn(async () => []), purgeTrashedPattern: vi.fn(async () => {}), restoreTrashedPattern: vi.fn(async () => {}),
}));
const community = vi.hoisted(() => ({
  listFavoriteCommunityPosts: vi.fn(async () => ({ ok: true, data: { posts: [] } })),
  setCommunityPostVisibility: vi.fn(), withdrawCommunityPost: vi.fn(),
}));
const renderCommunityPattern = vi.hoisted(() => vi.fn());

vi.mock('react', () => {
  const useEffect = (effect: () => void | (() => void), dependencies: readonly unknown[]) => {
    const slot = hooks.cursor++;
    const previous = hooks.effects[slot];
    const changed = !previous || previous.length !== dependencies.length || previous.some((value, index) => value !== dependencies[index]);
    hooks.effects[slot] = [...dependencies];
    if (changed) effect();
  };
  class Component {
    props: any;
    state: any;
    constructor(props: any) { this.props = props; this.state = {}; }
    setState(next: any) {
      this.state = { ...this.state, ...(typeof next === 'function' ? next(this.state) : next) };
    }
  }
  return {
    Component, default: {}, useEffect, useLayoutEffect: useEffect, useRef: <T,>(initial: T) => {
      const slot = hooks.cursor++;
      if (!(slot in hooks.slots)) hooks.slots[slot] = { current: initial };
      return hooks.slots[slot] as { current: T };
    }, useState: <T,>(initial: T | (() => T)) => {
      const slot = hooks.cursor++;
      if (!(slot in hooks.slots)) hooks.slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
      const set = (next: T | ((current: T) => T)) => {
        const current = hooks.slots[slot] as T;
        hooks.slots[slot] = typeof next === 'function' ? (next as (current: T) => T)(current) : next;
      };
      return [hooks.slots[slot] as T, set] as const;
    }, useCallback: <T,>(fn: T) => fn, useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  };
});
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ currentUser: auth.currentUser, userProfile: null, isVip: false, isPro: false }) }));
vi.mock('../utils/patternHistory', () => history);
vi.mock('../utils/communityApi', async (importOriginal) => ({ ...await importOriginal<typeof import('../utils/communityApi')>(), ...community }));
vi.mock('../utils/communityPatternSnapshot', () => ({ renderCommunityPattern }));
vi.mock('../utils/beadInventory', () => ({ getBeadInventorySnapshot: () => ({}), getServerBeadInventorySnapshot: () => ({}), subscribeBeadInventory: () => () => {} }));
vi.mock('../utils/dateUtils', () => ({ formatChinaDate: () => '2026-12-02 10:00' }));

import { UserProfileModal } from './UserProfileModal';

type Node = { type?: unknown; props?: Record<string, unknown> & { children?: unknown } };
const flush = async () => { for (let index = 0; index < 20; index += 1) await Promise.resolve(); };
const text = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' && 'props' in node ? text((node as Node).props?.children) : '';
const walk = (node: unknown, visit: (candidate: Node) => void): void => {
  if (Array.isArray(node)) { node.forEach((child) => walk(child, visit)); return; }
  if (node && typeof node === 'object' && 'props' in node) {
    const candidate = node as Node;
    visit(candidate);
    const children = candidate.props?.children;
    for (const child of Array.isArray(children) ? children : [children]) walk(child, visit);
  }
};
const find = (node: unknown, predicate: (candidate: Node) => boolean): Node => {
  const hits: Node[] = [];
  walk(node, (candidate) => { if (predicate(candidate)) hits.push(candidate); });
  if (hits.length === 0) throw new Error('Expected node was not found.');
  return hits[0];
};
const allButtons = (tree: unknown, label: string): Node[] => {
  const hits: Node[] = [];
  walk(tree, (candidate) => { if (candidate.type === 'button' && text(candidate).trim() === label) hits.push(candidate); });
  return hits;
};
const button = (tree: unknown, label: string): Node => {
  const hits = allButtons(tree, label);
  if (hits.length === 0) throw new Error(`Button "${label}" was not found.`);
  return hits[0];
};
const trashItem = (title: string) => ({
  id: `trash-${title}`, title, width: 10, height: 10, totalBeads: 500, thumbnailUrl: null,
  createdAt: 1, deletedAt: Date.now() - 86_400_000, purgeAt: Date.now() + 3 * 86_400_000, restoredStatus: 0 as const,
});

const props = { isOpen: true, onClose: vi.fn(), onOpenAccountManagement: vi.fn(), onContinueEditing: vi.fn(), onOpenCommunity: vi.fn() };
const render = (): unknown => { hooks.cursor = 0; return UserProfileModal(props); };
const flushAndRender = async (): Promise<unknown> => { render(); await flush(); return render(); };
// Under the bare-React mock, effects only run during a render: click → render → flush → render.
const clickAndWait = async (node: Node): Promise<unknown> => {
  const outcome = (node.props?.onClick as (() => void) | undefined)?.();
  render();
  await flush();
  return outcome;
};

describe('UserProfileModal recycle bin', () => {
  beforeEach(() => {
    hooks.cursor = 0; hooks.slots = []; hooks.effects = [];
    auth.currentUser = { uid: 'user-1', displayName: 'User one' };
    Object.values(history).forEach((mock) => { if (typeof mock === 'function' && 'mockReset' in mock) mock.mockReset(); });
    history.getUserExportedPatterns.mockResolvedValue([]);
    history.getExportedPatternPreview.mockResolvedValue(null);
    history.getTrashedPatterns.mockResolvedValue([]);
    history.patternDeletionActions.mockReturnValue([]);
    history.requiresExplicitCloudBinding.mockReturnValue(false);
  });

  it('loads the recycle bin on demand and lists deletions with remaining days', async () => {
    history.getTrashedPatterns.mockResolvedValue([trashItem('被删除的作品')]);
    let tree = await flushAndRender();
    await clickAndWait(button(tree, '回收站'));
    tree = render();
    expect(history.getTrashedPatterns).toHaveBeenCalledWith('user-1');
    expect(text(tree)).toContain('被删除的作品');
    expect(text(tree)).toContain('3 天后自动清除');
    expect(text(tree)).toContain('删除于 2026-12-02 10:00');
  });

  it('restores a trashed pattern back to the library', async () => {
    history.getTrashedPatterns.mockResolvedValue([trashItem('要恢复的作品')]);
    let tree = await flushAndRender();
    await clickAndWait(button(tree, '回收站'));
    tree = render();
    expect(text(tree)).toContain('要恢复的作品');
    await clickAndWait(button(tree, '恢复'));
    tree = render();
    expect(history.restoreTrashedPattern).toHaveBeenCalledWith('trash-要恢复的作品', 'user-1');
    expect(text(tree)).toContain('已恢复到我的图库');
    // Leaving the trash view re-opens the library list.
    expect(history.getUserExportedPatterns).toHaveBeenCalled();
    expect(text(tree)).not.toContain('天后自动清除');
  });

  it('purges only after the explicit confirm dialog', async () => {
    history.getTrashedPatterns.mockResolvedValue([trashItem('永久删除对象')]);
    let tree = await flushAndRender();
    await clickAndWait(button(tree, '回收站'));
    tree = render();
    await clickAndWait(button(tree, '彻底删除'));
    tree = render();
    // Opening the dialog must not purge yet.
    expect(history.purgeTrashedPattern).not.toHaveBeenCalled();
    // Under the bare-React mock the dialog is an unevaluated element: its
    // description lives in props, not in the text tree.
    const confirmDialog = find(tree, (node) => typeof node.props?.onConfirm === 'function'
      && typeof node.props?.isOpen === 'boolean' && node.props.isOpen === true);
    expect(String(confirmDialog.props?.description)).toContain('将被永久删除');
    (confirmDialog.props?.onConfirm as () => void)();
    await flush();
    tree = render();
    expect(history.purgeTrashedPattern).toHaveBeenCalledWith('trash-永久删除对象', 'user-1');
    expect(text(tree)).toContain('已彻底删除');
    expect(history.getTrashedPatterns).toHaveBeenCalledTimes(2);
  });

  it('shows the empty state when nothing is trashed', async () => {
    let tree = await flushAndRender();
    await clickAndWait(button(tree, '回收站'));
    tree = render();
    expect(text(tree)).toContain('回收站是空的');
  });
});
