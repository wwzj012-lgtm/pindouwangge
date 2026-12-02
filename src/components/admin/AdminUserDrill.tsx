import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminRequest } from './adminRequest';
import { AdminBadge, AdminButton, AdminErrorState, AdminLoading } from './AdminPrimitives';
import { AdminInlineEmpty } from './shared/AdminInlineEmpty';
import { AdminDataTable, type AdminDataTableColumn } from './shared/AdminDataTable';
import { AdminPagination } from './shared/AdminPagination';
import { dateText } from './adminUserModel';

/**
 * 批次 B ⑥：用户详情下钻（详情抽屉内 4 个页签）。
 *
 * - 作品 / 帖子：总数与实际数据一致（服务端 COUNT 同口径），分页 created/published DESC；
 * - 处罚时间线：结构化审计 UNION 旧版审计倒序，操作人可空 → 「—」；
 * - 积分账本：全量强制分页（默认 50/页、上限 100），服务端返回 serverBalance 与
 *   ledgerNet 两个聚合校验字段；前端**不做行累加**，只做字段级一致性展示
 *   （初始值 = 余额 − 账本净值，仅供核对，缺任一字段显示 —）。
 *
 * 空分区显示空态，不报错不造假。
 */

export type UserDrillTab = 'works' | 'posts' | 'moderation' | 'ledger';

export const userDrillTabs: Array<{ id: UserDrillTab; label: string }> = [
  { id: 'works', label: '作品列表' },
  { id: 'posts', label: '帖子列表' },
  { id: 'moderation', label: '封禁 / 处罚历史' },
  { id: 'ledger', label: '积分账本（全量）' },
];

export const USER_DRILL_PAGE_SIZE = 50;

interface DrillPage<T> { items: T[]; total: number; limit: number; offset: number }
interface DrillWorkItem { id: string; title: string; width: number; height: number; totalBeads: number; thumbnailUrl: string | null; status: number; createdAt: number }
interface DrillPostItem { id: string; title: string; publishedAt: number | null; state: string; visibility: number; likeCount: number }
interface DrillModerationItem { id: string; action: string; operatorUid: string | null; detail: string | null; occurredAt: number }
interface DrillLedgerItem { id: string; operationId: string; entryKind: string; deltaAvailableUnits: number; deltaHeldUnits: number; referenceType: string; referenceId: string; createdAt: number }
export interface DrillServerBalance { availableUnits: number | null; heldUnits: number | null; ledgerNet: number | null }

const DRILL_ENDPOINTS: Record<UserDrillTab, string> = {
  works: '/api/admin/users/drill/works',
  posts: '/api/admin/users/drill/posts',
  moderation: '/api/admin/users/drill/moderation',
  ledger: '/api/admin/users/drill/ledger',
};

/** 账本一致性派生值：初始值 = 当前余额 − 账本净变动（服务端聚合，前端不累加行）。 */
export function ledgerInitialValue(balance: DrillServerBalance | null): number | null {
  if (!balance || balance.availableUnits === null || balance.ledgerNet === null) return null;
  return balance.availableUnits - balance.ledgerNet;
}

export function UserDrillPanel({ request, uid }: { request: AdminRequest; uid: string }) {
  const [tab, setTab] = useState<UserDrillTab>('works');
  const [page, setPage] = useState<DrillPage<DrillWorkItem | DrillPostItem | DrillModerationItem | DrillLedgerItem> | null>(null);
  const [serverBalance, setServerBalance] = useState<DrillServerBalance | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [offset, setOffset] = useState(0);
  const epoch = useRef(0);

  const load = useCallback(async (target: UserDrillTab, targetOffset: number) => {
    const version = ++epoch.current;
    setLoading(true); setError('');
    try {
      const result = await request<DrillPage<DrillWorkItem | DrillPostItem | DrillModerationItem | DrillLedgerItem> & { serverBalance?: DrillServerBalance }>(
        `${DRILL_ENDPOINTS[target]}?uid=${encodeURIComponent(uid)}&limit=${USER_DRILL_PAGE_SIZE}&offset=${targetOffset}`,
      );
      if (version !== epoch.current) return;
      if (result.ok && result.data && Array.isArray(result.data.items)) {
        setPage(result.data); setServerBalance(result.data.serverBalance ?? null); setError('');
      } else {
        setPage(null);
        setError((result.status === 403 ? '读取被服务端拒绝（403）：' : '读取失败：') + (result.error ?? '请重试'));
      }
    } catch {
      if (version === epoch.current) { setPage(null); setError('读取失败，请检查网络后重试。'); }
    } finally {
      if (version === epoch.current) setLoading(false);
    }
  }, [request, uid]);

  useEffect(() => { void load(tab, offset); return () => { epoch.current++; }; }, [load, tab, offset]);

  const switchTab = (next: UserDrillTab) => {
    if (next === tab) return;
    setTab(next); setOffset(0);
  };

  const worksColumns: Array<AdminDataTableColumn<DrillWorkItem>> = [
    { key: 'title', label: '作品', render: item => <strong>{item.title}</strong> },
    { key: 'size', label: '规格', render: item => `${item.width} × ${item.height} · ${item.totalBeads} 颗` },
    { key: 'status', label: '状态', render: item => <AdminBadge tone={item.status === 1 ? 'success' : 'neutral'}>{item.status === 1 ? '已激活' : '草稿'}</AdminBadge> },
    { key: 'createdAt', label: '创建时间', render: item => dateText(item.createdAt) },
  ];
  const postsColumns: Array<AdminDataTableColumn<DrillPostItem>> = [
    { key: 'title', label: '帖子', render: item => <strong>{item.title}</strong> },
    { key: 'publishedAt', label: '发布时间', render: item => dateText(item.publishedAt) },
    { key: 'state', label: '状态', render: item => <AdminBadge tone={item.state === 'visible' ? 'success' : 'danger'}>{item.state === 'visible' ? '可见' : '已下架'}</AdminBadge> },
    { key: 'likeCount', label: '点赞', numeric: true, render: item => String(item.likeCount) },
  ];
  const moderationColumns: Array<AdminDataTableColumn<DrillModerationItem>> = [
    { key: 'occurredAt', label: '时间', render: item => dateText(item.occurredAt) },
    { key: 'action', label: '动作', render: item => <AdminBadge>{item.action}</AdminBadge> },
    { key: 'operatorUid', label: '操作人', render: item => <span className="admin-mono">{item.operatorUid ?? '—'}</span> },
    { key: 'detail', label: '原因 / 备注', render: item => <small className="admin-final-excerpt">{item.detail ?? '—'}</small> },
  ];
  const ledgerColumns: Array<AdminDataTableColumn<DrillLedgerItem>> = [
    { key: 'createdAt', label: '时间', render: item => dateText(item.createdAt) },
    { key: 'entryKind', label: '类型', render: item => <AdminBadge>{item.entryKind}</AdminBadge> },
    { key: 'delta', label: '可用积分变动', numeric: true, render: item => <span>{item.deltaAvailableUnits > 0 ? '+' : ''}{item.deltaAvailableUnits}</span> },
    { key: 'reference', label: '关联', render: item => <small className="admin-mono">{item.referenceType} · {item.referenceId}</small> },
  ];

  const columns = tab === 'works' ? worksColumns
    : tab === 'posts' ? postsColumns
    : tab === 'moderation' ? moderationColumns : ledgerColumns;

  const initialValue = ledgerInitialValue(serverBalance);

  return <section className="admin-user-drill" data-user-drill={uid} aria-label="用户详情下钻">
    <div className="admin-module-tabs" role="group" aria-label="下钻分区">
      {userDrillTabs.map(item => (
        <AdminButton key={item.id} data-user-drill-tab={item.id} aria-pressed={tab === item.id}
          variant={tab === item.id ? 'primary' : 'secondary'} onClick={() => switchTab(item.id)}>{item.label}</AdminButton>
      ))}
    </div>
    {tab === 'ledger' && <dl className="admin-detail-facts" data-user-drill-balance aria-label="积分余额校验">
      <div><dt>当前可用余额（服务端）</dt><dd>{serverBalance?.availableUnits ?? '—'}</dd></div>
      <div><dt>账本净变动（服务端 SUM）</dt><dd>{serverBalance?.ledgerNet ?? '—'}</dd></div>
      <div><dt>推导初始值（余额 − 净变动）</dt><dd>{initialValue === null ? '—' : initialValue}</dd></div>
    </dl>}
    {error && <AdminErrorState message={error} retry={() => void load(tab, offset)} busy={loading} />}
    <div aria-busy={loading}>
      {!page ? loading ? <AdminLoading label="正在读取下钻数据…" /> : null
        : page.items.length === 0
          ? <AdminInlineEmpty testId={`user-drill-${tab}`}
            message={tab === 'moderation' ? '没有处罚记录——该用户没有受限历史。'
              : tab === 'ledger' ? '没有积分流水——该用户暂无账本记录。'
              : tab === 'works' ? '没有作品——该用户还没有创建拼豆图纸。'
              : '没有帖子——该用户还没有发布社区内容。'} />
          : <>
            <AdminDataTable columns={columns} rows={page.items} rowKey={item => item.id} ariaLabel="下钻数据列表" minWidth={640}
              rowAttrs={(item: { id: string }) => ({ 'data-drill-row': item.id })} />
            <AdminPagination label="下钻分页" total={page.total} limit={page.limit} offset={page.offset} busy={loading}
              onPageChange={nextOffset => setOffset(nextOffset)} pageSizeOptions={[50, 100]}
              onLimitChange={() => setOffset(0)} />
            <p className="admin-stage-footnote">共 {page.total} 条 · 每页 {page.limit} 条。</p>
          </>}
    </div>
  </section>;
}
