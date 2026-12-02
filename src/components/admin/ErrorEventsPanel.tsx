import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminRequest } from './adminRequest';
import { AdminBadge, AdminButton, AdminConfirmDialog, AdminEmptyState, AdminErrorState, AdminLoading, AdminToolbar } from './AdminPrimitives';
import { AdminDataTable, type AdminDataTableColumn } from './shared/AdminDataTable';
import { AdminPagination } from './shared/AdminPagination';
import { useAdminUrlState } from './adminUrlState';
import { AdminInlineEmpty } from './shared/AdminInlineEmpty';
import { FilterBar } from './shared/FilterBar';
import { dateText } from './adminUserModel';

/**
 * 批次 B ⑦：错误事件闭环面板（挂在 runLogs 板块新页签）。
 *
 * GET /api/admin/error-events（cap logs.read）：默认 open（未处理），
 * occurred_at DESC，支持 resolved=open|resolved|all、errorCode、from/to、分页。
 * 「标记已解决」走 POST /api/admin/error-events/resolve（defineAdminWrite 审计），
 * 已解决事件不可重复标记（409 文案透出）。
 * 筛选与页码进 URL（er_ 前缀：er_st / er_from / er_to / er_pg）。
 */

export interface ErrorEventItem {
  id: string;
  source: string;
  errorCode: string | null;
  message: string;
  fingerprint: string;
  context: unknown;
  requestId: string | null;
  userUid: string | null;
  occurredAt: number;
  resolvedAt: number | null;
}

interface ErrorEventPage { items: ErrorEventItem[]; total: number; limit: number; offset: number; resolved: string }

/** 错误事件筛选 URL 键（统一键 _st/_from/_to/_pg）。 */
export interface ErrorEventUrlState { st: string; from: string; to: string; pg: number }
export const errorEventUrlDefaults: ErrorEventUrlState = { st: 'open', from: '', to: '', pg: 1 };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const RESOLVED_STATES = ['open', 'resolved', 'all'] as const;
type ResolvedState = typeof RESOLVED_STATES[number];

const STATE_LABELS: Record<ResolvedState, string> = { open: '未处理', resolved: '已解决', all: '全部' };

/** 严格序列化：非法状态回 open，非法日期不进 URL。 */
export function errorEventsQuery(state: ErrorEventUrlState, limit: number, offset: number): string {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const resolved: ResolvedState = (RESOLVED_STATES as readonly string[]).includes(state.st) ? state.st as ResolvedState : 'open';
  params.set('resolved', resolved);
  if (DATE_PATTERN.test(state.from)) params.set('from', state.from);
  if (DATE_PATTERN.test(state.to)) params.set('to', state.to);
  return `?${params.toString()}`;
}

export function resolvedTone(item: Pick<ErrorEventItem, 'resolvedAt'>): 'success' | 'warning' {
  return item.resolvedAt ? 'success' : 'warning';
}

export function resolvedLabel(item: Pick<ErrorEventItem, 'resolvedAt'>): string {
  return item.resolvedAt ? '已解决' : '未处理';
}

export function ErrorEventsPanel({ request, pageSize = 30 }: { request: AdminRequest; pageSize?: number }) {
  const [filters, setFilters] = useAdminUrlState<ErrorEventUrlState>('er', errorEventUrlDefaults);
  const [limit, setLimit] = useState(pageSize);
  const page = Math.max(1, Math.floor(filters.pg));
  const offset = (page - 1) * limit;
  const [pageData, setPageData] = useState<ErrorEventPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingResolve, setPendingResolve] = useState<ErrorEventItem | null>(null);
  const [resolving, setResolving] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const epoch = useRef(0);

  const load = useCallback(async (targetFilters: ErrorEventUrlState, targetLimit: number, targetOffset: number) => {
    const version = ++epoch.current;
    setLoading(true); setError('');
    try {
      const result = await request<ErrorEventPage>('/api/admin/error-events' + errorEventsQuery(targetFilters, targetLimit, targetOffset));
      if (version !== epoch.current) return;
      if (result.ok && result.data && Array.isArray(result.data.items)) {
        setPageData(result.data); setError('');
      } else {
        setPageData(null);
        setError((result.status === 403 ? '读取错误事件被服务端拒绝（403）：' : '错误事件读取失败：') + (result.error ?? '请重试'));
      }
    } catch {
      if (version === epoch.current) { setPageData(null); setError('读取失败，请检查网络后重试。'); }
    } finally {
      if (version === epoch.current) setLoading(false);
    }
  }, [request]);

  useEffect(() => { void load(filters, limit, offset); return () => { epoch.current++; }; }, [load, filters, limit, offset]);

  const confirmResolve = useCallback(async () => {
    const target = pendingResolve;
    if (!target || resolving) return;
    setResolving(true); setActionError('');
    try {
      const result = await request<{ resolved: boolean; id: string }>('/api/admin/error-events/resolve', {
        method: 'POST', body: JSON.stringify({ id: target.id }),
      });
      if (!result.ok) { setActionError(result.error ?? '标记失败，请重试'); return; }
      setPendingResolve(null);
      setNotice(`错误事件 ${target.id} 已标记解决；仪表盘「未处理错误」下次刷新同步减少。`);
      await load(filters, limit, offset);
    } catch {
      setActionError('标记请求失败，请检查网络后重试');
    } finally {
      setResolving(false);
    }
  }, [pendingResolve, resolving, request, filters, limit, offset, load]);

  const columns: Array<AdminDataTableColumn<ErrorEventItem>> = [
    { key: 'occurredAt', label: '发生时间', render: item => dateText(item.occurredAt) },
    { key: 'errorCode', label: '错误码', render: item => <span className="admin-mono">{item.errorCode ?? '—'}</span> },
    { key: 'message', label: '消息', render: item => <small className="admin-final-excerpt">{item.message}</small> },
    { key: 'fingerprint', label: '指纹', render: item => <small className="admin-mono admin-final-excerpt">{item.fingerprint}</small> },
    { key: 'userUid', label: '关联用户', render: item => <span className="admin-mono">{item.userUid ?? '—'}</span> },
    {
      key: 'status', label: '状态', render: item => <AdminBadge tone={resolvedTone(item)}>{resolvedLabel(item)}{item.resolvedAt ? ` · ${dateText(item.resolvedAt)}` : ''}</AdminBadge>,
    },
    {
      key: 'actions', label: '操作', sticky: 'right',
      render: item => item.resolvedAt
        ? <AdminButton iconOnly variant="ghost" disabled aria-label={`已解决 ${item.id}`} title="已解决的事件不可重复标记">✓</AdminButton>
        : <AdminButton data-error-resolve={item.id} disabled={resolving || loading}
          onClick={() => setPendingResolve(item)}>标记已解决</AdminButton>,
    },
  ];

  const currentState: ResolvedState = (RESOLVED_STATES as readonly string[]).includes(filters.st) ? filters.st as ResolvedState : 'open';

  return <section aria-label="错误事件" aria-busy={loading}>
    <AdminToolbar actions={<AdminButton busy={loading} onClick={() => void load(filters, limit, offset)}>刷新事件</AdminButton>}>
      <h2>错误事件</h2>
      <p>未处理事件按发生时间倒序；「标记已解决」写入 resolved_at 与审计，已解决事件不可重复标记。仪表盘「未处理错误」口径与本列表一致。</p>
    </AdminToolbar>
    <div className="admin-module-tabs" role="group" aria-label="处理状态">
      {RESOLVED_STATES.map(state => (
        <AdminButton key={state} data-error-state={state} aria-pressed={currentState === state}
          variant={currentState === state ? 'primary' : 'secondary'}
          onClick={() => setFilters({ st: state, pg: 1 })}>{STATE_LABELS[state]}</AdminButton>
      ))}
    </div>
    <FilterBar label="错误事件筛选" className="admin-stage-panel admin-log-filters"
      filters={<>
        <label>起始日期<input data-error-from type="date" value={filters.from}
          onChange={event => setFilters({ from: event.target.value, pg: 1 })} /></label>
        <label>结束日期<input data-error-to type="date" value={filters.to}
          onChange={event => setFilters({ to: event.target.value, pg: 1 })} /></label>
      </>}
      actions={<>
        <AdminButton variant="primary" busy={loading} onClick={() => void load(filters, limit, offset)}>查询</AdminButton>
        <AdminButton disabled={loading} onClick={() => setFilters(errorEventUrlDefaults)}>重置</AdminButton>
      </>} />
    {notice && <p className="admin-success-message" role="status">{notice}</p>}
    {actionError && <AdminErrorState title="标记未完成" message={actionError} retry={() => setActionError('')} />}
    {error && <AdminErrorState message={error} retry={() => void load(filters, limit, offset)} busy={loading} />}
    <div className="admin-stage-panel" aria-busy={loading}>
      {!pageData ? loading ? <AdminLoading /> : <AdminEmptyState title="尚无成功读取结果" />
        : pageData.items.length === 0
          ? <AdminInlineEmpty testId="error-events"
            message={currentState === 'open'
              ? '没有未处理错误——系统运行正常，新错误会出现在这里。'
              : '没有匹配错误——试试放宽日期范围或切换状态'}
            actionLabel={currentState === 'open' ? undefined : '重置筛选'}
            onAction={currentState === 'open' ? undefined : () => setFilters(errorEventUrlDefaults)} />
          : <>
            <AdminDataTable columns={columns} rows={pageData.items} rowKey={item => item.id} ariaLabel="错误事件列表" minWidth={760}
              rowAttrs={item => ({ 'data-error-row': item.id })} />
            <AdminPagination label="错误事件分页" total={pageData.total} limit={pageData.limit} offset={pageData.offset} busy={loading}
              onPageChange={nextOffset => setFilters({ pg: Math.floor(nextOffset / limit) + 1 })}
              pageSizeOptions={[10, 20, 30, 50, 100]}
              onLimitChange={nextLimit => { setLimit(nextLimit); setFilters({ pg: 1 }); }} />
          </>}
    </div>
    <AdminConfirmDialog open={Boolean(pendingResolve)} title="确认标记已解决"
      description="写入 resolved_at 与 resolved_by 并记审计；已解决事件不可重复标记。"
      subject={pendingResolve ? `${pendingResolve.id} · ${pendingResolve.errorCode ?? '无错误码'}` : ''}
      impact={`消息：${pendingResolve?.message ?? ''}`}
      confirmLabel="确认标记" pending={resolving}
      onClose={() => { if (!resolving) setPendingResolve(null); }}
      onConfirm={() => void confirmResolve()} />
  </section>;
}
