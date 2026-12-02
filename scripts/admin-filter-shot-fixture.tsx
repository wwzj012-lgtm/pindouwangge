/**
 * 管理端视觉重设计 v2 截图 fixture：离线挂载真实组件于完整 admin 外壳中。
 *
 * - 请求 mock 全离线：用户列表 / 标签目录 / 运行日志（活动 + 审计双源）固定返回，无网络请求；
 * - AuthContext 由打包脚本替换为固定账号（与 AdminUsers.browser.test.ts 同模式）；
 * - 外壳（深色侧栏 + 顶栏 + admin-main）与 AdminConsole 结构一致，全部 admin-* 样式
 *   都作用域在 .admin-root 下，截图须一致地包一层。
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ShieldEllipsis, Users, KeyRound, ScrollText, Megaphone, Settings, ArrowLeft, RefreshCw, LogOut } from 'lucide-react';
import { AdminUsers } from '../src/components/admin/AdminUsers';
import { RunLogsViewer } from '../src/components/admin/RunLogsViewer';
import type { AdminRequest } from '../src/components/admin/adminRequest';
import type { UserDetail } from '../src/components/admin/adminUserModel';

/** 用户查询页样例数据（8 个用户，覆盖会员档位 / 限制状态 / 标签）。 */
const sampleUsers = [
  { uid: 'uid_8f3a21c4d9e74b02a6', email: 'linxiaoyu@example.com', displayName: '林小雨', member_type: 2 as const, member_expire: 1798761600000, createdAt: 1704038400000, updatedAt: 1735689600000, lastActiveAt: 1735603200000, authProvider: 'wechat', tags: [{ id: 't1', key: 'creator', displayName: '优质创作者' }, { id: 't2', key: 'vip', displayName: '年度会员' }], moderation: { status: 'active' as const, reason: '' } },
  { uid: 'uid_2b7e90d1f4c3487ab5', email: 'chen.mo@example.com', displayName: '陈默', member_type: 1 as const, member_expire: 1743465600000, createdAt: 1706716800000, updatedAt: 1735430400000, lastActiveAt: 1735516800000, authProvider: 'guest', tags: [{ id: 't3', key: 'beta', displayName: '内测用户' }], moderation: { status: 'active' as const, reason: '' } },
  { uid: 'uid_5c1d8e2fa9b64370ce', email: 'wangfang@example.com', displayName: '王芳', member_type: 0 as const, member_expire: null, createdAt: 1709520000000, updatedAt: 1735008000000, lastActiveAt: 1735430400000, authProvider: 'guest', tags: [], moderation: { status: 'active' as const, reason: '' } },
  { uid: 'uid_a9f4c3b8e2d14756d0', email: 'zhoujie@example.com', displayName: '周杰', member_type: 2 as const, member_expire: 1827331200000, createdAt: 1711843200000, updatedAt: 1735344000000, lastActiveAt: 1735344000000, authProvider: 'wechat', tags: [{ id: 't1', key: 'creator', displayName: '优质创作者' }], moderation: { status: 'active' as const, reason: '' } },
  { uid: 'uid_d0e7b1a4f8c93562ba', email: 'li.na@example.com', displayName: '李娜', member_type: 0 as const, member_expire: null, createdAt: 1713993600000, updatedAt: 1734998400000, lastActiveAt: 1735257600000, authProvider: 'guest', tags: [], moderation: { status: 'suspended' as const, reason: '社区违规：重复刷帖', expiresAt: 1736505600000 } },
  { uid: 'uid_f3c8a2d6e1b74d90cf', email: 'sunlei@example.com', displayName: '孙磊', member_type: 1 as const, member_expire: 1748649600000, createdAt: 1716412800000, updatedAt: 1735267200000, lastActiveAt: 1735267200000, authProvider: 'guest', tags: [{ id: 't2', key: 'vip', displayName: '年度会员' }], moderation: { status: 'active' as const, reason: '' } },
  { uid: 'uid_71e4d9b0c3f8a625e4', email: 'zhangwei@example.com', displayName: '张伟', member_type: 0 as const, member_expire: null, createdAt: 1719148800000, updatedAt: 1734864000000, lastActiveAt: 1735171200000, authProvider: 'guest', tags: [], moderation: { status: 'active' as const, reason: '' } },
  { uid: 'uid_c6b0f5a3e8d29471ac', email: 'xu.qing@example.com', displayName: '徐晴', member_type: 2 as const, member_expire: 1800000000000, createdAt: 1721692800000, updatedAt: 1735430400000, lastActiveAt: 1735603200000, authProvider: 'wechat', tags: [{ id: 't1', key: 'creator', displayName: '优质创作者' }, { id: 't2', key: 'vip', displayName: '年度会员' }], moderation: { status: 'active' as const, reason: '' } },
];

const sampleTags = [
  { id: 't1', key: 'creator', displayName: '优质创作者' },
  { id: 't2', key: 'vip', displayName: '年度会员' },
  { id: 't3', key: 'beta', displayName: '内测用户' },
];

/** 运行日志页样例数据：活动日志 + 审计日志两个数据源。 */
const activityEventTypes = [
  'community_post.published', 'work.created', 'credits.checked_in',
  'auth.login', 'work.updated', 'community_post.liked',
];
const activityItems = Array.from({ length: 30 }, (_, index) => ({
  id: `act_${String(index + 1).padStart(3, '0')}`,
  actorUid: sampleUsers[index % sampleUsers.length].uid,
  eventType: activityEventTypes[index % activityEventTypes.length],
  entityType: activityEventTypes[index % activityEventTypes.length].split('.')[0],
  entityId: `ent_${9000 + index}`,
  metadata: {},
  occurredAt: 1735641600000 - index * 3600_000,
}));
const auditItems = Array.from({ length: 12 }, (_, index) => ({
  id: `aud_${String(index + 1).padStart(3, '0')}`,
  operatorUid: 'operator-one',
  operatorEmail: 'ops@example.com',
  action: ['roles.update', 'user.ban', 'code.grant', 'announcement.publish'][index % 4],
  details: null,
  timestamp: 1735641600000 - index * 7200_000,
}));

/** AdminUsers 离线 request：列表 / 标签 / 详情全覆盖。 */
const usersRequest: AdminRequest = (async path => {
  if (path.includes('/user-tags')) return { ok: true, status: 200, data: { items: sampleTags } };
  if (path.includes('/users/detail')) {
    const uid = new URLSearchParams(path.slice(path.indexOf('?'))).get('uid') ?? '';
    const user = sampleUsers.find(item => item.uid === uid) ?? sampleUsers[0];
    const detail: UserDetail = { user, tags: user.tags, notes: [], moderation: { status: user.moderation.status, reason: user.moderation.reason }, aggregates: { works: 12, publicPosts: 5 }, credits: { availableUnits: 48200, heldUnits: 1200, unitsPerPoint: 100, updatedAt: 1735603200000 }, recentActivity: { at: user.lastActiveAt ?? 0, source: 'work_updated' } };
    return { ok: true, status: 200, data: detail };
  }
  return { ok: true, status: 200, data: { items: sampleUsers, total: sampleUsers.length, limit: 20, offset: 0 } };
}) as AdminRequest;

/** RunLogsViewer 离线 request：按 type 回显活动 / 审计日志，total=128 保证分页多页。 */
const runLogsRequest: AdminRequest = (async path => {
  const params = new URLSearchParams(path.slice(path.indexOf('?')));
  const type = params.get('type') === 'audit' ? 'audit' : 'activity';
  const limit = Number(params.get('limit') ?? '30');
  const offset = Number(params.get('offset') ?? '0');
  const items = type === 'audit' ? auditItems : activityItems;
  return { ok: true, status: 200, data: { type, items: items.slice(offset, offset + limit), total: 128, limit, offset } };
}) as AdminRequest;

const NAV_GROUPS = [
  { label: '运营总览', items: [{ id: 'users', label: '用户查询', icon: Users }, { id: 'roles', label: '角色权限', icon: KeyRound }] },
  { label: '内容与日志', items: [{ id: 'runLogs', label: '运行日志', icon: ScrollText }, { id: 'community', label: '社区审核', icon: Megaphone }] },
  { label: '平台配置', items: [{ id: 'config', label: '系统配置', icon: Settings }] },
];
const PAGE_META: Record<string, { title: string; group: string }> = {
  users: { title: '用户查询', group: '运营总览' },
  runLogs: { title: '运行日志', group: '内容与日志' },
};

function Shell({ page, children }: { page: string; children: React.ReactNode }) {
  const meta = PAGE_META[page];
  return <div className="admin-root">
    <aside className="admin-sidebar">
      <div className="admin-brand"><span className="admin-brand-mark"><ShieldEllipsis aria-hidden="true" /></span><div><strong>拼豆管理工作台</strong><small>运营与平台管理</small></div></div>
      <nav className="admin-navigation" aria-label="后台菜单">{NAV_GROUPS.map(group =>
        <section className="admin-nav-group" key={group.label}>
          <h2>{group.label}</h2>
          {group.items.map(item => <button type="button" className="admin-nav-item" key={item.id} aria-current={item.id === page ? 'page' : undefined}>
            <item.icon aria-hidden="true" /><span>{item.label}</span></button>)}
        </section>)}
      </nav>
      <div className="admin-sidebar-footer"><button type="button" className="admin-button admin-button--ghost"><ArrowLeft aria-hidden="true" />返回前台</button></div>
    </aside>
    <div className="admin-layout">
      <header className="admin-header">
        <div className="admin-header-title"><div>
          <nav className="admin-breadcrumb" aria-label="面包屑"><span>管理工作台</span><span>{meta.group}</span></nav>
          <h1>{meta.title}</h1>
        </div></div>
        <div className="admin-header-actions">
          <div className="admin-account">
            <span className="admin-account-name">运营管理员</span>
            <span className="admin-account-session"><i aria-hidden="true" />会话有效</span>
          </div>
          <button type="button" className="admin-button admin-button--ghost admin-button--icon" aria-label="刷新"><RefreshCw aria-hidden="true" /></button>
          <button type="button" className="admin-button admin-button--ghost admin-button--icon" aria-label="退出后台会话"><LogOut aria-hidden="true" /></button>
        </div>
      </header>
      <main className="admin-main" id="admin-main">
        <div className="admin-module" data-admin-module={page}>{children}</div>
      </main>
    </div>
  </div>;
}

/** 按 page 挂载对应模块：'users' → 用户查询页；'runLogs' → 运行日志页。 */
export function runAdminShot(page: 'users' | 'runLogs'): void {
  const request = page === 'users' ? usersRequest : runLogsRequest;
  const root = createRoot(document.getElementById('root')!);
  root.render(<Shell page={page}>{page === 'users'
    ? <AdminUsers request={request} />
    : <RunLogsViewer request={request} />}</Shell>);
}
